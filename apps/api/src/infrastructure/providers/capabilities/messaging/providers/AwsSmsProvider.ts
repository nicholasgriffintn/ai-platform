import { putAwsS3Object, formatProviderError } from "@ngriffin_uk/polychat-ai-providers";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { readResponseBytesWithinLimit } from "@ngriffin_uk/polychat-utility-server/http";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";
import { getExtensionFromMimeType } from "@ngriffin_uk/polychat-utility-server/mime";
import { getStringRecordValue } from "@ngriffin_uk/polychat-utility-server/objects";
import { isPashiQrPngUrl } from "@ngriffin_uk/polychat-utility-server/qr";
import { AwsClient } from "aws4fetch";
import type { Context } from "hono";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import { StorageService } from "~/infrastructure/storage";

import { trimSmsBody } from "../sms";
import type {
  AwsSmsCredentials,
  IncomingMessage,
  MessagingProvider,
  MessagingWebhookMessage,
} from "../types";
import { confirmSnsSubscription, readVerifiedSnsEnvelope, type SnsEnvelope } from "./aws-sns";

const AWS_END_USER_MESSAGING_SERVICE = "sms-voice";
const AWS_END_USER_MESSAGING_SMS_V2_ENDPOINT_PREFIX = "sms-voice.pinpoint";
const AWS_END_USER_MESSAGING_TARGET_PREFIX = "PinpointSMSVoiceV2";
const AWS_S3_MEDIA_URL_PATTERN = /^s3:\/\/([a-z0-9.-]{3,63})\/.+$/;
const AWS_MMS_MEDIA_MIME_PREFIXES = ["image/", "audio/", "video/"];
const AWS_MMS_MAX_REMOTE_MEDIA_BYTES = 5 * 1024 * 1024;

function normaliseAwsMediaInput(mediaUrls: string[] | undefined): string | null {
  const [url, ...extraUrls] = (mediaUrls ?? []).map((value) => value.trim()).filter(Boolean);

  if (!url) {
    return null;
  }

  if (extraUrls.length > 0) {
    throw new AssistantError(
      "AWS End User Messaging MMS supports exactly one media URL",
      ErrorType.PARAMS_ERROR,
    );
  }

  return url;
}

export function parseIncomingAwsSmsMessage(envelope: SnsEnvelope): IncomingMessage {
  const parsedMessage = safeParseJson<Record<string, unknown>>(envelope.Message);
  const messageRecord = parsedMessage && typeof parsedMessage === "object" ? parsedMessage : {};
  const body =
    parsedMessage && typeof parsedMessage === "object"
      ? (getStringRecordValue(messageRecord, "messageBody") ?? "")
      : envelope.Message.trim();
  const from =
    getStringRecordValue(messageRecord, "originationNumber") ??
    getStringRecordValue(messageRecord, "from");
  const to =
    getStringRecordValue(messageRecord, "destinationNumber") ??
    getStringRecordValue(messageRecord, "to");

  const messageId =
    envelope.MessageId?.trim() || getStringRecordValue(messageRecord, "messageId")?.trim();

  if (!messageId || !from || !body) {
    throw new AssistantError(
      "AWS End User Messaging inbound payload is missing a message id, sender, or content",
      ErrorType.PARAMS_ERROR,
    );
  }

  return { kind: "message", messageId, from, to, body };
}

export class AwsSmsProvider implements MessagingProvider {
  public readonly id = "aws-sms" as const;

  constructor(
    private readonly credentials: AwsSmsCredentials,
    private readonly serviceContext?: ServiceContext,
  ) {}

  private buildMmsMediaKey(mimeType: string): string {
    const extension = getExtensionFromMimeType(mimeType, "bin");
    const prefix = this.credentials.mediaKeyPrefix?.replace(/^\/+|\/+$/g, "") || "mms";
    const userId = this.serviceContext?.user?.id ?? "unknown-user";

    return `${prefix}/${userId}/${Date.now()}-${generateId()}.${extension}`;
  }

  private async uploadMmsMedia(params: { body: ArrayBuffer; mimeType: string }): Promise<string> {
    if (!this.credentials.mediaBucket) {
      throw new AssistantError(
        "AWS End User Messaging MMS media bucket must be configured to send first-party media",
        ErrorType.CONFIGURATION_ERROR,
      );
    }

    const key = this.buildMmsMediaKey(params.mimeType);

    await putAwsS3Object({
      accessKeyId: this.credentials.accessKeyId,
      secretAccessKey: this.credentials.secretAccessKey,
      region: this.credentials.region,
      bucket: this.credentials.mediaBucket,
      key,
      body: params.body,
      contentType: params.mimeType,
      errorMessage: "Failed to upload AWS MMS media to S3",
    });

    return `s3://${this.credentials.mediaBucket}/${key}`;
  }

  private async prepareMmsMediaUrl(mediaUrl: string): Promise<string> {
    if (AWS_S3_MEDIA_URL_PATTERN.test(mediaUrl)) {
      return mediaUrl;
    }

    if (!this.credentials.mediaBucket) {
      throw new AssistantError(
        "AWS End User Messaging MMS media bucket must be configured to send first-party media",
        ErrorType.CONFIGURATION_ERROR,
      );
    }

    if (!this.serviceContext) {
      throw new AssistantError(
        "AWS End User Messaging MMS requires service context to resolve first-party media",
        ErrorType.CONFIGURATION_ERROR,
      );
    }

    if (isPashiQrPngUrl(mediaUrl)) {
      this.serviceContext.requireUser();
      const response = await fetch(mediaUrl);

      const mimeType = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();

      if (!response.ok || !mimeType?.startsWith("image/")) {
        await response.body?.cancel();
        throw new AssistantError(
          "Failed to fetch QR image for AWS End User Messaging MMS",
          ErrorType.EXTERNAL_API_ERROR,
        );
      }

      return this.uploadMmsMedia({
        body: new Uint8Array(
          await readResponseBytesWithinLimit(response, AWS_MMS_MAX_REMOTE_MEDIA_BYTES),
        ).buffer,
        mimeType,
      });
    }

    const user = this.serviceContext.requireUser();
    const blob = await StorageService.forPrivateAssets(this.serviceContext).getPrivateAssetBlob(
      mediaUrl,
      user.id,
      this.serviceContext.env.API_BASE_URL,
      { allowedMimePrefixes: AWS_MMS_MEDIA_MIME_PREFIXES },
    );

    if (!blob) {
      throw new AssistantError(
        "AWS End User Messaging MMS media must be an s3:// URL or a first-party private asset URL",
        ErrorType.PARAMS_ERROR,
      );
    }

    return this.uploadMmsMedia({
      body: await blob.arrayBuffer(),
      mimeType: blob.type || "application/octet-stream",
    });
  }

  private async sendAwsJsonOperation(params: {
    operation: "SendMediaMessage" | "SendTextMessage";
    body: Record<string, unknown>;
    errorMessage: string;
  }): Promise<void> {
    const aws = new AwsClient({
      accessKeyId: this.credentials.accessKeyId,
      secretAccessKey: this.credentials.secretAccessKey,
      region: this.credentials.region,
      service: AWS_END_USER_MESSAGING_SERVICE,
    });
    const response = await aws.fetch(
      `https://${AWS_END_USER_MESSAGING_SMS_V2_ENDPOINT_PREFIX}.${this.credentials.region}.amazonaws.com/`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-amz-json-1.0",
          "X-Amz-Target": `${AWS_END_USER_MESSAGING_TARGET_PREFIX}.${params.operation}`,
        },
        body: JSON.stringify(params.body),
      },
    );

    if (!response.ok) {
      throw new AssistantError(
        await formatProviderError(response, params.errorMessage),
        ErrorType.EXTERNAL_API_ERROR,
        response.status,
      );
    }
  }

  private buildCommonSendBody(params: { to: string; body: string }): Record<string, unknown> {
    return {
      ConfigurationSetName: this.credentials.configurationSetName,
      Context: this.credentials.context,
      DestinationPhoneNumber: params.to,
      DryRun: this.credentials.dryRun,
      MaxPrice: this.credentials.maxPrice,
      MessageBody: trimSmsBody(params.body),
      MessageFeedbackEnabled: this.credentials.messageFeedbackEnabled,
      OriginationIdentity: this.credentials.originationIdentity,
      ProtectConfigurationId: this.credentials.protectConfigurationId,
      TimeToLive: this.credentials.timeToLive,
    };
  }

  async parseIncoming(c: Context): Promise<MessagingWebhookMessage> {
    const { region, topicArn } = this.credentials;
    const envelope = await readVerifiedSnsEnvelope(await c.req.json(), { region, topicArn });

    if (envelope.Type === "Notification") {
      return parseIncomingAwsSmsMessage(envelope);
    }

    if (envelope.Type === "SubscriptionConfirmation") {
      await confirmSnsSubscription(envelope, region);
    }

    return {
      kind: "control",
      response: {
        success: true,
        message:
          envelope.Type === "SubscriptionConfirmation"
            ? "AWS SNS subscription confirmed"
            : "AWS SNS unsubscribe confirmation verified",
        messageId: envelope.MessageId,
      },
    };
  }

  async send(params: { to: string; body: string; mediaUrls?: string[] }): Promise<void> {
    const mediaUrl = normaliseAwsMediaInput(params.mediaUrls);

    if (mediaUrl) {
      const preparedMediaUrl = await this.prepareMmsMediaUrl(mediaUrl);

      await this.sendAwsJsonOperation({
        operation: "SendMediaMessage",
        errorMessage: "AWS End User Messaging media send failed",
        body: {
          ...this.buildCommonSendBody(params),
          MediaUrls: [preparedMediaUrl],
        },
      });

      return;
    }

    await this.sendAwsJsonOperation({
      operation: "SendTextMessage",
      errorMessage: "AWS End User Messaging send failed",
      body: {
        ...this.buildCommonSendBody(params),
        DestinationCountryParameters: this.credentials.destinationCountryParameters,
        Keyword: this.credentials.keyword,
        MessageType: this.credentials.messageType ?? "TRANSACTIONAL",
      },
    });
  }
}

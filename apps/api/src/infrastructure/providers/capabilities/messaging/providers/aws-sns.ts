import { createVerify, X509Certificate } from "node:crypto";

import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import z from "zod/v4";

const requiredText = z.string().trim().min(1);

const snsMessageSchema = z.object({
  MessageId: requiredText,
  TopicArn: requiredText,
  Message: z.string().min(1),
  Timestamp: requiredText,
  SignatureVersion: z.enum(["1", "2"]),
  Signature: requiredText,
  SigningCertURL: requiredText,
});

const snsSubscriptionSchema = snsMessageSchema.extend({
  SubscribeURL: requiredText,
  Token: requiredText,
});

const snsEnvelopeSchema = z.discriminatedUnion("Type", [
  snsMessageSchema.extend({
    Type: z.literal("Notification"),
    Subject: z.string().optional(),
  }),
  snsSubscriptionSchema.extend({ Type: z.literal("SubscriptionConfirmation") }),
  snsSubscriptionSchema.extend({ Type: z.literal("UnsubscribeConfirmation") }),
]);

export type SnsEnvelope = z.infer<typeof snsEnvelopeSchema>;
type SnsSubscription = Extract<SnsEnvelope, { SubscribeURL: string }>;

const SIGNATURE_ALGORITHMS = { "1": "RSA-SHA1", "2": "RSA-SHA256" } as const;

function untrusted(message: string): AssistantError {
  return new AssistantError(message, ErrorType.AUTHENTICATION_ERROR);
}

function requireSnsUrl(value: string, region: string): URL {
  const url = URL.canParse(value) ? new URL(value) : null;

  if (
    url?.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.host !== `sns.${region}.amazonaws.com`
  ) {
    throw untrusted("AWS SNS URL is not trusted");
  }

  return url;
}

function requireConfiguredTopic(topicArn: string, region: string, expected?: string): void {
  const [prefix, , service, topicRegion] = topicArn.split(":");

  if (
    prefix !== "arn" ||
    service !== "sns" ||
    topicRegion !== region ||
    (expected && topicArn !== expected)
  ) {
    throw untrusted("AWS SNS topic does not match configuration");
  }
}

function canonicalMessage(envelope: SnsEnvelope): string {
  const fields =
    envelope.Type === "Notification"
      ? {
          Message: envelope.Message,
          MessageId: envelope.MessageId,
          ...(envelope.Subject ? { Subject: envelope.Subject } : {}),
          Timestamp: envelope.Timestamp,
          TopicArn: envelope.TopicArn,
          Type: envelope.Type,
        }
      : {
          Message: envelope.Message,
          MessageId: envelope.MessageId,
          SubscribeURL: envelope.SubscribeURL,
          Timestamp: envelope.Timestamp,
          Token: envelope.Token,
          TopicArn: envelope.TopicArn,
          Type: envelope.Type,
        };

  return Object.entries(fields)
    .map(([name, value]) => `${name}\n${value}\n`)
    .join("");
}

async function loadSigningCertificate(value: string, region: string): Promise<X509Certificate> {
  const url = requireSnsUrl(value, region);

  if (!url.pathname.startsWith("/SimpleNotificationService-") || !url.pathname.endsWith(".pem")) {
    throw untrusted("AWS SNS signing certificate URL is not trusted");
  }

  const response = await fetch(url);

  if (!response.ok) {
    throw untrusted("AWS SNS signing certificate could not be loaded");
  }

  try {
    return new X509Certificate(await response.text());
  } catch {
    throw untrusted("Invalid AWS SNS signing certificate");
  }
}

export async function readVerifiedSnsEnvelope(
  payload: unknown,
  { region, topicArn }: { region: string; topicArn?: string },
): Promise<SnsEnvelope> {
  const parsed = snsEnvelopeSchema.safeParse(payload);

  if (!parsed.success) {
    throw new AssistantError("Unsupported AWS SNS payload", ErrorType.PARAMS_ERROR);
  }

  const envelope = parsed.data;

  requireConfiguredTopic(envelope.TopicArn, region, topicArn);
  const certificate = await loadSigningCertificate(envelope.SigningCertURL, region);
  const verified = createVerify(SIGNATURE_ALGORITHMS[envelope.SignatureVersion])
    .update(canonicalMessage(envelope))
    .verify(certificate.publicKey, envelope.Signature, "base64");

  if (!verified) {
    throw untrusted("Invalid AWS SNS signature");
  }

  return envelope;
}

export async function confirmSnsSubscription(
  envelope: SnsSubscription,
  region: string,
): Promise<void> {
  const response = await fetch(requireSnsUrl(envelope.SubscribeURL, region));

  if (!response.ok) {
    throw new AssistantError(
      `AWS SNS subscription confirmation failed: ${response.statusText}`,
      ErrorType.EXTERNAL_API_ERROR,
    );
  }
}

import type { ModelConfigItem } from "@ngriffin_uk/polychat-schemas";
import { isRecord, readTrimmedString } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { AwsClient } from "aws4fetch";

import {
  createAsyncInvocationMetadata,
  type AsyncInvocationMetadata,
} from "../../../async-invocation.js";
import { resolveAwsCredentials } from "../../../credentials.js";
import type { ProviderStorage } from "../../../host.js";
import { extractTextFromMessageContent, formatMessages } from "../../../messages.js";
import { createCommonParameters, getToolsForProvider } from "../../../parameters.js";
import { gatewayUrl, resolvePlatformGateway, resolveUserGateway } from "../../../transport.js";
import type {
  ProviderResponse,
  ProviderAsyncInvocationResult,
  ChatCompletionParameters,
} from "../../../types/index.js";
import { createEventStreamParser } from "../../../utils/awsEventStream.js";
import { formatBedrockMessages } from "../../../utils/bedrockContent.js";
import { buildBedrockReasoningRequest } from "../../../utils/bedrockReasoning.js";
import { formatProviderError } from "../../../utils/errors.js";
import { safeParseJSON } from "../../../utils/helpers.js";
import { bedrockAdapter } from "../adapters/bedrock.js";
import { BaseProvider } from "./base.js";

const DEFAULT_OUTPUT_BUCKET = "polychat-embeddings";

function getModalityInfo(modelConfig?: ModelConfigItem | null) {
  const inputs = modelConfig?.modalities?.input ?? ["text"];
  const outputs = modelConfig?.modalities?.output ?? inputs;

  return {
    inputs,
    outputs,
    outputSet: new Set(outputs),
  };
}

const ASYNC_SUCCESS_STATUSES = new Set(["SUCCEEDED", "SUCCESS", "COMPLETED"]);
const ASYNC_FAILURE_STATUSES = new Set(["FAILED", "ERROR", "CANCELLED", "TIMED_OUT"]);

export class BedrockProvider extends BaseProvider {
  name = "bedrock";
  supportsStreaming = true;
  isOpenAiCompatible = false;
  adapter = bedrockAdapter;

  protected getProviderKeyName(): string {
    return "bedrock";
  }

  private getRegion(): string {
    return "us-east-1";
  }

  protected async getEndpoint(params: ChatCompletionParameters): Promise<string> {
    return this.buildOperationUrl(
      params,
      this.resolveOperationPath(params, await this.findModelConfig(params)),
    );
  }

  private resolveOperationPath(
    params: ChatCompletionParameters,
    modelConfig?: ModelConfigItem | null,
  ): string {
    const streamingOperation = modelConfig?.bedrockStreamingApiOperation;
    const defaultOperation = modelConfig?.bedrockApiOperation;

    if (params.stream) {
      if (streamingOperation) {
        return streamingOperation;
      }

      if (defaultOperation) {
        return defaultOperation;
      }

      return "converse-stream";
    }

    if (defaultOperation) {
      return defaultOperation;
    }

    return "converse";
  }

  private isAsyncOperation(operationPath: string): boolean {
    return operationPath === "async-invoke";
  }

  private async resolveBedrockTarget(
    params: ChatCompletionParameters,
    presignedUrl: string,
    region: string,
  ): Promise<{ url: string; authorization?: string }> {
    const url = new URL(presignedUrl);
    const gatewayPath = `bedrock-runtime/${region}${url.pathname}`;
    const keyStore = this.runtime.host.keyStore(params.env);
    const userGateway = await resolveUserGateway(params.context?.user?.id, keyStore);

    if (userGateway) {
      const base = new URL(gatewayUrl(userGateway.accountId, userGateway.gatewayId, "aws-bedrock"));

      url.host = base.host;
      url.pathname = `${base.pathname}/${gatewayPath}`;

      return { url: url.toString(), authorization: `Bearer ${userGateway.token}` };
    }

    const platformGateway = await resolvePlatformGateway(params.env, "aws-bedrock");

    if (platformGateway) {
      const base = new URL(platformGateway.url);

      url.host = base.host;
      url.pathname = `${base.pathname.replace(/\/$/, "")}/${gatewayPath}`;

      return { url: url.toString(), authorization: platformGateway.authorization };
    }

    return { url: presignedUrl };
  }

  private buildOperationUrl(params: ChatCompletionParameters, operationPath: string): string {
    const baseUrl = this.getRuntimeUrl(this.getRegion());

    return this.isAsyncOperation(operationPath)
      ? `${baseUrl}/async-invoke`
      : `${baseUrl}/model/${params.model}/${operationPath}`;
  }

  private getRuntimeUrl(region: string): string {
    return `https://bedrock-runtime.${region}.amazonaws.com`;
  }

  protected async getHeaders(): Promise<Record<string, string>> {
    return {
      "Content-Type": "application/json",
    };
  }

  async mapParameters(
    params: ChatCompletionParameters,
    _storageService?: ProviderStorage | null,
    _assetsUrl?: string,
  ): Promise<Record<string, any>> {
    const modelConfig = await this.requireModelConfig(params);

    const modalityInfo = getModalityInfo(modelConfig);
    const isImageType = modalityInfo.outputSet.has("image");
    const isVideoType = modalityInfo.outputSet.has("video");

    if (isVideoType) {
      const prompt = extractTextFromMessageContent(params.messages?.at(-1)?.content);
      const bucket = params.env.EMBEDDINGS_OUTPUT_BUCKET || DEFAULT_OUTPUT_BUCKET;
      const sanitizedBucket = bucket.replace(/^s3:\/\//, "");
      const outputPrefix = `${params.model}/${params.completion_id || Date.now()}`;
      const s3Uri = `s3://${sanitizedBucket}/${outputPrefix}/`;
      const bucketOwner = params.env.EMBEDDINGS_OUTPUT_BUCKET_OWNER;

      const s3OutputDataConfig: Record<string, string> = {
        s3Uri,
      };

      if (bucketOwner) {
        s3OutputDataConfig.bucketOwner = bucketOwner;
      }

      return {
        modelId: params.model,
        modelInput: {
          taskType: "TEXT_VIDEO",
          textToVideoParams: {
            text: prompt,
          },
          videoGenerationConfig: {
            durationSeconds: 6,
            fps: 24,
            dimension: "1280x720",
          },
        },
        outputDataConfig: {
          s3OutputDataConfig: {
            ...s3OutputDataConfig,
          },
        },
      };
    }

    if (isImageType) {
      return {
        textToImageParams: {
          text: extractTextFromMessageContent(params.messages?.at(-1)?.content),
        },
        taskType: "TEXT_IMAGE",
        imageGenerationConfig: {
          quality: "standard",
          width: 1280,
          height: 1280,
          numberOfImages: 1,
        },
      };
    }

    const commonParams = createCommonParameters(
      params,
      modelConfig,
      this.name,
      this.isOpenAiCompatible,
    );

    const toolsParams = getToolsForProvider(params, modelConfig, this.name);
    const toolConfig = toolsParams.tools ? { toolConfig: { tools: toolsParams.tools } } : {};
    const reasoning = buildBedrockReasoningRequest(params, modelConfig);
    const bedrockMessages = formatBedrockMessages(params, {
      includeReasoning: reasoning.additionalModelRequestFields !== undefined,
      includeTools: toolsParams.tools !== undefined,
    });

    const systemPromptConfig =
      params.system_prompt && modelConfig?.supportsPromptCaching
        ? {
            system: [
              {
                text: params.system_prompt,
              },
              {
                cachePoint: { type: "default" },
              },
            ],
          }
        : params.system_prompt
          ? { system: [{ text: params.system_prompt }] }
          : {};

    return {
      ...systemPromptConfig,
      messages: bedrockMessages,
      inferenceConfig: {
        temperature: reasoning.allowsSampling ? commonParams.temperature : undefined,
        maxTokens: reasoning.maxTokens ?? commonParams.max_tokens,
        topP: reasoning.allowsSampling ? commonParams.top_p : undefined,
      },
      ...toolConfig,
      ...(reasoning.additionalModelRequestFields
        ? {
            additionalModelRequestFields: reasoning.additionalModelRequestFields,
          }
        : {}),
    };
  }

  private async sendRequest(
    params: ChatCompletionParameters,
    request: {
      url: string;
      method: "GET" | "POST";
      region: string;
      body?: Record<string, unknown>;
      userId?: number;
      failure: string;
    },
  ): Promise<Response> {
    const { url, method, region, userId, failure } = request;
    const { accessKey, secretKey } = await resolveAwsCredentials(
      this.runtime.host,
      {
        env: params.env,
        user: userId ? { id: userId } : params.context?.user,
        credentialAuthority: params.credentialAuthority,
      },
      this.name,
    );
    const body = request.body && JSON.stringify(request.body);
    const signed = await new AwsClient({
      accessKeyId: accessKey,
      secretAccessKey: secretKey,
      region,
      service: "bedrock",
    }).sign(url, { method, headers: body ? await this.getHeaders() : {}, body });
    const target = await this.resolveBedrockTarget(params, signed.url, region);

    if (target.authorization) {
      signed.headers.set("cf-aig-authorization", target.authorization);
    }

    const response = await fetch(target.url, { method, headers: signed.headers, body });

    if (!response.ok) {
      throw new AssistantError(
        await formatProviderError(response, failure),
        ErrorType.PROVIDER_ERROR,
        response.status,
      );
    }

    return response;
  }

  private async readResponse(response: Response): Promise<Record<string, any>> {
    return {
      ...(await safeParseJSON<Record<string, any>>(response, "Bedrock")),
      eventId: response.headers.get("cf-aig-event-id"),
      log_id: response.headers.get("cf-aig-log-id"),
      cacheStatus: response.headers.get("cf-aig-cache-status"),
    };
  }

  async countTokens(
    params: ChatCompletionParameters,
    userId?: number,
  ): Promise<{ inputTokens: number }> {
    await this.validateParams(params);

    return this.track(params, userId, async () => {
      const response = await this.sendRequest(params, {
        url: this.buildOperationUrl(params, "count-tokens"),
        method: "POST",
        region: this.getRegion(),
        userId,
        failure: "Failed to count tokens with Bedrock",
        body: {
          input: {
            converse: {
              ...(params.system_prompt && { system: [{ text: params.system_prompt }] }),
              messages: formatBedrockMessages({
                ...params,
                messages: formatMessages(this, params.messages ?? []),
              }),
            },
          },
        },
      });
      const { inputTokens } = await safeParseJSON<{ inputTokens: number }>(response, "Bedrock");

      return { inputTokens };
    });
  }

  protected async performRequest(
    params: ChatCompletionParameters,
    modelConfig: ModelConfigItem,
    _headers: Record<string, string>,
    userId?: number,
  ): Promise<ProviderResponse> {
    const region = this.getRegion();
    const operation = this.resolveOperationPath(params, modelConfig);
    const response = await this.sendRequest(params, {
      url: this.buildOperationUrl(params, operation),
      method: "POST",
      region,
      userId,
      failure: "Failed to get response from Bedrock",
      body: await this.mapParameters(params),
    });

    if (this.isAsyncOperation(operation)) {
      return this.createAsyncResponse(await this.readResponse(response), region, operation);
    }

    if (params.stream) {
      if (!response.body) {
        throw new AssistantError(
          "Bedrock returned an empty streaming body",
          ErrorType.PROVIDER_ERROR,
        );
      }

      return response.body.pipeThrough(createEventStreamParser());
    }

    return this.formatResponse(await this.readResponse(response), params, userId);
  }

  private createAsyncResponse(
    initialResponse: Record<string, any>,
    region: string,
    operation: string,
  ): ProviderResponse {
    const invocationArn =
      initialResponse.invocationArn ||
      initialResponse.arn ||
      initialResponse.response?.invocationArn;

    if (!invocationArn) {
      throw new AssistantError(
        "Bedrock async invoke did not return an invocationArn",
        ErrorType.PROVIDER_ERROR,
      );
    }

    const placeholder = [
      {
        type: "text" as const,
        text: "Video generation in progress. We'll update this message once the results are ready.",
      },
    ];

    return {
      response: placeholder,
      status: "in_progress",
      data: {
        asyncInvocation: createAsyncInvocationMetadata({
          provider: this.name,
          id: invocationArn,
          type: "bedrock.asyncInvoke",
          pollIntervalMs: 6000,
          initialResponse,
          context: { region, invocationArn, operation },
          contentHints: {
            placeholder,
            failure: [{ type: "text", text: "Video generation failed. Please try again." }],
          },
        }),
      },
    };
  }

  private async formatAsyncResult(
    raw: Record<string, any>,
    params: ChatCompletionParameters,
    userId?: number,
  ): Promise<ProviderResponse> {
    const formatted = await this.formatResponse(raw, params, userId);
    const modelConfig = await this.findModelConfig(params);

    if (!isRecord(formatted) || !getModalityInfo(modelConfig).outputSet.has("video")) {
      return formatted;
    }

    const videoUrl = raw.outputDataConfig?.s3OutputDataConfig?.s3Uri;

    return {
      ...formatted,
      response: videoUrl
        ? `Your video is ready. You will find the video here: ${videoUrl}`
        : "Your video is being processed...",
    };
  }

  async getAsyncInvocationStatus(
    metadata: AsyncInvocationMetadata,
    params: ChatCompletionParameters,
    userId?: number,
  ): Promise<ProviderAsyncInvocationResult> {
    const invocationArn = readTrimmedString(metadata.context?.invocationArn) ?? metadata.id;
    const region =
      readTrimmedString(metadata.context?.region) ??
      params.env.BEDROCK_AWS_REGION ??
      this.getRegion();
    const data = await this.readResponse(
      await this.sendRequest(params, {
        url: `${this.getRuntimeUrl(region)}/async-invoke/${encodeURIComponent(invocationArn)}`,
        method: "GET",
        region,
        userId,
        failure: "Failed to poll async invocation status from Bedrock",
      }),
    );
    const raw = { ...metadata.initialResponse, ...data, invocationArn };
    const status = String(
      data.status || data.invocationStatus || data.response?.status || "IN_PROGRESS",
    ).toUpperCase();

    if (ASYNC_SUCCESS_STATUSES.has(status)) {
      return {
        status: "completed",
        result: await this.formatAsyncResult(raw, params, userId),
        raw,
      };
    }

    return { status: ASYNC_FAILURE_STATUSES.has(status) ? "failed" : "in_progress", raw };
  }
}

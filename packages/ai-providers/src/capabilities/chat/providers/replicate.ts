import { isRecord } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import {
  createAsyncInvocationMetadata,
  type AsyncInvocationMetadata,
} from "../../../async-invocation.js";
import { fetchProviderJson } from "../../../fetch.js";
import type { ProviderStorage } from "../../../host.js";
import { buildInputSchemaInput } from "../../../input-schema.js";
import type {
  ProviderResponse,
  ProviderAsyncInvocationResult,
  ChatCompletionParameters,
} from "../../../types/index.js";
import { predictionAdapter } from "../adapters/prediction.js";
import { BaseProvider } from "./base.js";

export class ReplicateProvider extends BaseProvider {
  name = "replicate";
  supportsStreaming = false;
  isOpenAiCompatible = false;
  protected directBaseUrl = "https://api.replicate.com";
  adapter = predictionAdapter;

  protected getProviderKeyName(): string {
    return "REPLICATE_API_TOKEN";
  }

  protected async validateParams(params: ChatCompletionParameters): Promise<void> {
    await super.validateParams(params);

    const hasContent = Boolean(params.messages?.at(-1)?.content);
    const hasBodyInput = Boolean(params.body?.input);

    if (!hasContent && !hasBodyInput) {
      throw new AssistantError("Missing last message content", ErrorType.PARAMS_ERROR);
    }
  }

  protected async getEndpoint(): Promise<string> {
    return "v1/predictions";
  }

  protected async getHeaders(params: ChatCompletionParameters): Promise<Record<string, string>> {
    const apiKey = await this.getApiKey(params, params.context?.user?.id);
    const waitSecondsOption = params.replicate_wait_seconds;
    const waitSeconds =
      typeof waitSecondsOption === "number" && Number.isFinite(waitSecondsOption)
        ? Math.max(0, Math.min(60, Math.floor(waitSecondsOption)))
        : 30;

    return {
      Authorization: `Token ${apiKey}`,
      "Content-Type": "application/json",
      Prefer: `wait=${waitSeconds}`,
    };
  }

  async mapParameters(
    params: ChatCompletionParameters,
    _storageService?: ProviderStorage | null,
    _assetsUrl?: string,
  ): Promise<Record<string, any>> {
    const modelConfig = await this.requireModelConfig(params);

    const { input } = buildInputSchemaInput(params, modelConfig);

    const payload: Record<string, any> = {
      version: params.version || modelConfig.matchingModel,
      input,
    };

    return payload;
  }

  protected async formatResponse(
    data: unknown,
    params: ChatCompletionParameters,
    userId?: number,
  ): Promise<ProviderResponse> {
    if (!isRecord(data) || data.status === "succeeded") {
      return super.formatResponse(data, params, userId);
    }

    if (typeof data.id !== "string" || !data.id) {
      throw new AssistantError(
        "Replicate async response did not include an id",
        ErrorType.PROVIDER_ERROR,
      );
    }

    const placeholder = [
      {
        type: "text" as const,
        text: "Generation in progress. We'll update this message once the results are ready.",
      },
    ];

    return {
      response: placeholder,
      status: "in_progress",
      data: {
        asyncInvocation: createAsyncInvocationMetadata({
          provider: this.name,
          id: data.id,
          type: "replicate.prediction",
          pollIntervalMs: 5000,
          initialResponse: data,
          context: { version: params.version || params.model },
          contentHints: {
            placeholder,
            failure: [{ type: "text", text: "Generation failed. Please try again." }],
          },
        }),
        id: data.id,
        status: data.status,
      },
    };
  }

  async getAsyncInvocationStatus(
    metadata: AsyncInvocationMetadata,
    params: ChatCompletionParameters,
    userId?: number,
  ): Promise<ProviderAsyncInvocationResult> {
    const apiKey = await this.getApiKey(params, userId);
    const endpoint = `v1/predictions/${encodeURIComponent(metadata.id)}`;
    const target = await this.resolveRequestTarget(params, endpoint, {
      Authorization: `Token ${apiKey}`,
    });

    const data = await fetchProviderJson<Record<string, unknown>>(this.name, target.url, {
      method: "GET",
      headers: target.headers,
    });
    const status = String(data.status || "").toLowerCase();

    if (status === "succeeded") {
      const formatted = await this.formatResponse(data, params, userId);

      return {
        status: "completed",
        result: formatted,
        raw: data,
      };
    }

    if (
      status === "failed" ||
      status === "canceled" ||
      status === "cancelled" ||
      status === "aborted"
    ) {
      return {
        status: "failed",
        raw: data,
      };
    }

    return {
      status: "in_progress",
      raw: data,
    };
  }
}

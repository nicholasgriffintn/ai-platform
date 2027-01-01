import type { ModelConfigItem } from "@ngriffin_uk/polychat-schemas";
import { isRecord, generateId } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { omitUndefinedValues } from "@ngriffin_uk/polychat-utility-server/objects";

import { createAsyncInvocationMetadata } from "../../../async-invocation.js";
import type { AsyncInvocationMetadata } from "../../../async-invocation.js";
import { fetchAIResponse } from "../../../fetch.js";
import type { FetchAIResponseOptions } from "../../../fetch.js";
import { trackProviderMetrics } from "../../../metrics.js";
import {
  createCommonParameters,
  getToolsForProvider,
  createStreamingParameters,
} from "../../../parameters.js";
import type {
  ProviderResponse,
  ProviderAsyncInvocationResult,
  ChatCompletionParameters,
} from "../../../types/index.js";
import {
  buildHuggingFaceExtraBody,
  getHuggingFaceFetchOptions,
  getHuggingFaceLoadingError,
  getHuggingFaceLoadingPollIntervalMs,
  type HuggingFaceLoadingError,
} from "../../../utils/huggingFace.js";
import { compatibleAdapter } from "../adapters/openai.js";
import { BaseProvider } from "./base.js";

export class HuggingFaceProvider extends BaseProvider {
  name = "huggingface";
  supportsStreaming = true;
  isOpenAiCompatible = false;
  adapter = compatibleAdapter;

  protected getProviderKeyName(): string {
    return "HUGGINGFACE_TOKEN";
  }

  protected validateParams(params: ChatCompletionParameters): void {
    void super.validateParams(params);
    this.validateAiGatewayToken(params);
  }

  protected async getEndpoint(_params: ChatCompletionParameters): Promise<string> {
    return "https://router.huggingface.co/v1/chat/completions";
  }

  protected async getHeaders(params: ChatCompletionParameters): Promise<Record<string, string>> {
    const apiKey = await this.getApiKey(params, params.context?.user?.id);

    return this.buildAiGatewayHeaders(params, apiKey);
  }

  protected getFetchOptions(
    params: ChatCompletionParameters,
    modelConfig: ModelConfigItem,
  ): FetchAIResponseOptions {
    return getHuggingFaceFetchOptions(params, modelConfig);
  }

  async mapParameters(params: ChatCompletionParameters): Promise<Record<string, any>> {
    const modelConfig = await this.runtime.host.models.getModelConfigByMatchingModel(
      params.model || "",
      params.env,
      params.provider || this.name,
    );

    if (!modelConfig) {
      throw new AssistantError(
        `Model configuration not found for ${params.model}`,
        ErrorType.CONFIGURATION_ERROR,
      );
    }

    const commonParams = createCommonParameters(
      params,
      modelConfig,
      this.name,
      this.isOpenAiCompatible,
    );

    const streamingParams = createStreamingParameters(
      modelConfig,
      this.supportsStreaming,
      params.stream,
    );

    return omitUndefinedValues({
      ...commonParams,
      ...streamingParams,
      ...getToolsForProvider(params, modelConfig, this.name),
      ...buildHuggingFaceExtraBody(params, modelConfig),
    });
  }

  private createLoadingResponse(
    params: ChatCompletionParameters,
    body: Record<string, any>,
    endpoint: string,
    loadingError: HuggingFaceLoadingError,
  ): Record<string, any> {
    const placeholderContent = [
      {
        type: "text" as const,
        text: "Hugging Face is loading this model. We'll update this message once it is ready.",
      },
    ];

    const asyncInvocationData = createAsyncInvocationMetadata({
      provider: this.name,
      id: generateId(),
      type: "huggingface.chat-completion.retry",
      pollIntervalMs: getHuggingFaceLoadingPollIntervalMs(loadingError.estimatedTimeSeconds),
      initialResponse: loadingError.body,
      context: {
        model: params.model,
        endpoint,
        body: {
          ...body,
          stream: false,
        },
      },
      contentHints: {
        placeholder: placeholderContent,
        progress: placeholderContent,
        failure: [
          {
            type: "text",
            text: "Hugging Face could not load this model. Please try again later.",
          },
        ],
      },
    });

    return {
      response: placeholderContent,
      status: "in_progress",
      data: {
        asyncInvocation: asyncInvocationData,
        estimated_time: loadingError.estimatedTimeSeconds,
        error: loadingError.message,
      },
    };
  }

  async getResponse(params: ChatCompletionParameters, userId?: number): Promise<ProviderResponse> {
    this.validateParams(params);

    const headers = await this.getHeaders(params);
    const modelConfig = await this.runtime.host.models.getModelConfigByMatchingModel(
      params.model || "",
      params.env,
      params.provider || this.name,
    );

    if (!modelConfig) {
      throw new AssistantError(`Model ${params.model} not found`, ErrorType.CONFIGURATION_ERROR);
    }

    return trackProviderMetrics(this.runtime.host, {
      provider: this.name,
      model: this.requireModel(params),
      operation: async () => {
        const body = await this.mapParameters(params);
        const endpoint = await this.getEndpoint(params);

        try {
          const data = await fetchAIResponse(
            this.isOpenAiCompatible,
            this.name,
            endpoint,
            headers,
            body,
            params.env,
            this.getFetchOptions(params, modelConfig),
          );

          if (data instanceof ReadableStream) {
            return data;
          }

          return await this.formatResponse(data, params);
        } catch (error) {
          const loadingError = getHuggingFaceLoadingError(error);

          if (loadingError && !params.stream) {
            return this.createLoadingResponse(params, body, endpoint, loadingError);
          }

          throw error;
        }
      },
      settings: this.buildMetricsSettings(params),
      userId,
      completion_id: params.completion_id,
      request: params,
    });
  }

  async getAsyncInvocationStatus(
    metadata: AsyncInvocationMetadata,
    params: ChatCompletionParameters,
    userId?: number,
  ): Promise<ProviderAsyncInvocationResult> {
    const context = metadata.context || {};
    const body = isRecord(context.body) ? (context.body as Record<string, any>) : undefined;
    const endpoint = typeof context.endpoint === "string" ? context.endpoint : undefined;
    const model = typeof context.model === "string" ? context.model : params.model;

    if (!body || !endpoint || !model) {
      return {
        status: "failed",
        raw: {
          error: "Missing Hugging Face retry context",
        },
      };
    }

    const pollParams: ChatCompletionParameters = {
      ...params,
      model,
      provider: this.name,
      stream: false,
    };

    this.validateAiGatewayToken(pollParams);

    const apiKey = await this.getApiKey(pollParams, userId);
    const headers = this.buildAiGatewayHeaders(pollParams, apiKey);
    const modelConfig = await this.runtime.host.models.getModelConfigByMatchingModel(
      model,
      params.env,
      this.name,
    );
    const fetchOptions = this.getFetchOptions(
      pollParams,
      modelConfig || {
        matchingModel: model,
        provider: this.name,
        modalities: { input: ["text"], output: ["text"] },
      },
    );

    try {
      const data = await fetchAIResponse<Record<string, any>>(
        this.isOpenAiCompatible,
        this.name,
        endpoint,
        headers,
        {
          ...body,
          stream: false,
        },
        params.env,
        fetchOptions,
      );

      return {
        status: "completed",
        result: await this.formatResponse(data, pollParams, userId),
        raw: data,
      };
    } catch (error) {
      const loadingError = getHuggingFaceLoadingError(error);

      if (loadingError) {
        return {
          status: "in_progress",
          raw: loadingError.body,
        };
      }

      return {
        status: "failed",
        raw: {
          error: error instanceof Error ? error.message : "Hugging Face retry failed",
        },
      };
    }
  }
}

import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import type { ModelConfigItem } from "@ngriffin_uk/polychat-schemas";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { detectStreaming } from "@ngriffin_uk/polychat-utility-server/streaming";

import type { AsyncInvocationMetadata } from "../../../async-invocation.js";
import { resolveHostProviderApiKey } from "../../../credentials.js";
import { fetchAIResponse, type FetchAIResponseOptions } from "../../../fetch.js";
import { formatProviderResponse, type ChatAdapter } from "../../../formatter/index.js";
import { getAiGatewayCacheHeaders, getAiGatewayMetadataHeaders } from "../../../gateway.js";
import type { ProviderStorage } from "../../../host.js";
import { trackProviderMetrics } from "../../../metrics.js";
import {
  createCommonParameters,
  createStreamingParameters,
  getToolsForProvider,
} from "../../../parameters.js";
import type { ProviderRuntime } from "../../../runtime.js";
import { resolveTransport, type RequestTarget } from "../../../transport.js";
import type {
  ChatCompletionParameters,
  ProviderAsyncInvocationResult,
  ProviderResponse,
} from "../../../types/index.js";
import {
  buildMetricsSettings,
  parseStoredProviderConfiguration,
  requireStoredConfigurationValue,
} from "../../../utils/helpers.js";
import { resolvePrivateAssetUrls } from "../../../utils/privateAssets.js";

const logger = getLogger({ prefix: "lib/providers/base" });

export interface AIProvider {
  name: string;
  supportsStreaming: boolean;
  adapter?: ChatAdapter;
  getResponse(params: ChatCompletionParameters, userId?: number): Promise<ProviderResponse>;
  countTokens?(params: ChatCompletionParameters, userId?: number): Promise<{ inputTokens: number }>;
  getAsyncInvocationStatus?(
    metadata: AsyncInvocationMetadata,
    params: ChatCompletionParameters,
    userId?: number,
  ): Promise<ProviderAsyncInvocationResult>;
}

export abstract class BaseProvider implements AIProvider {
  abstract name: string;
  abstract supportsStreaming: boolean;
  abstract isOpenAiCompatible: boolean;
  protected directBaseUrl?: string;
  adapter?: ChatAdapter;

  protected supportsStreamUsageOption = true;

  constructor(protected readonly runtime: ProviderRuntime) {}

  protected abstract getProviderKeyName(): string;

  async defaultMapParameters(
    params: ChatCompletionParameters,
    storageService?: ProviderStorage | null,
    assetsUrl?: string,
  ): Promise<Record<string, unknown>> {
    const modelConfig = await this.requireModelConfig(params);
    const providerParams = storageService
      ? await resolvePrivateAssetUrls({
          params,
          storageService,
          assetsUrl,
        })
      : params;

    const commonParams = createCommonParameters(
      providerParams,
      modelConfig,
      this.name,
      this.isOpenAiCompatible,
    );

    const streamingParams = createStreamingParameters(
      modelConfig,
      this.supportsStreaming,
      providerParams.stream,
      { includeUsage: this.supportsStreamUsageOption },
    );

    const toolsParams = getToolsForProvider(providerParams, modelConfig, this.name);

    return {
      ...commonParams,
      ...streamingParams,
      ...toolsParams,
    };
  }

  mapParameters?(
    params: ChatCompletionParameters,
    storageService?: ProviderStorage | null,
    assetsUrl?: string,
  ): Promise<Record<string, unknown>>;

  protected async getApiKey(params: ChatCompletionParameters, userId?: number): Promise<string> {
    return resolveHostProviderApiKey(this.runtime.host, {
      env: params.env,
      providerName: this.name,
      envKeyName: this.getProviderKeyName(),
      userId,
      credentialAuthority: params.credentialAuthority,
      logger,
    });
  }

  private storedCredentialCache = new WeakMap<
    ChatCompletionParameters,
    Promise<{ rawKey: string; configuration: Record<string, string> | null }>
  >();

  protected resolveStoredCredential(params: ChatCompletionParameters): Promise<{
    rawKey: string;
    configuration: Record<string, string> | null;
  }> {
    let cached = this.storedCredentialCache.get(params);

    if (!cached) {
      cached = this.getApiKey(params, params.context?.user?.id).then((rawKey) => ({
        rawKey,
        configuration: parseStoredProviderConfiguration(rawKey),
      }));
      this.storedCredentialCache.set(params, cached);
    }

    return cached;
  }

  protected async getConfiguredApiKey(params: ChatCompletionParameters): Promise<string> {
    const { rawKey, configuration } = await this.resolveStoredCredential(params);

    return configuration
      ? requireStoredConfigurationValue(configuration, this.getProviderKeyName(), this.name)
      : rawKey;
  }

  protected validateParams(params: ChatCompletionParameters): void | Promise<void> {
    if (!params.model && !params.version) {
      throw new AssistantError("Missing model or version", ErrorType.PARAMS_ERROR);
    }
  }

  protected requireModel(params: ChatCompletionParameters): string {
    if (!params.model) {
      throw new AssistantError("Missing model", ErrorType.PARAMS_ERROR);
    }

    return params.model;
  }

  protected findModelConfig(
    params: ChatCompletionParameters,
  ): Promise<ModelConfigItem | null | undefined> {
    return this.runtime.host.models.getModelConfigByMatchingModel(
      params.model || "",
      params.env,
      params.provider || this.name,
      params.context?.user?.id,
    );
  }

  protected async requireModelConfig(params: ChatCompletionParameters): Promise<ModelConfigItem> {
    const modelConfig = await this.findModelConfig(params);

    if (!modelConfig) {
      throw new AssistantError(
        `Model configuration not found for ${params.model}`,
        ErrorType.CONFIGURATION_ERROR,
      );
    }

    return modelConfig;
  }

  protected getAuthHeaders(apiKey: string): Record<string, string> {
    return { Authorization: `Bearer ${apiKey}` };
  }

  protected buildHeaders(params: ChatCompletionParameters, apiKey: string): Record<string, string> {
    return {
      ...this.getAuthHeaders(apiKey),
      "Content-Type": "application/json",
      "cf-aig-metadata": JSON.stringify(getAiGatewayMetadataHeaders(params)),
      ...getAiGatewayCacheHeaders(params),
    };
  }

  protected async getHeaders(params: ChatCompletionParameters): Promise<Record<string, string>> {
    return this.buildHeaders(params, await this.getApiKey(params, params.context?.user?.id));
  }

  protected track<T>(
    params: ChatCompletionParameters,
    userId: number | undefined,
    operation: () => Promise<T>,
  ): Promise<T> {
    return trackProviderMetrics(this.runtime.host, {
      provider: this.name,
      model: this.requireModel(params),
      operation,
      settings: buildMetricsSettings(params),
      userId,
      completion_id: params.completion_id,
      request: params,
    });
  }

  protected getFetchOptions(
    _params: ChatCompletionParameters,
    modelConfig: ModelConfigItem,
  ): FetchAIResponseOptions {
    return {
      requestTimeout: modelConfig.timeout,
      maxAttempts: 1,
    };
  }

  protected abstract getEndpoint(params: ChatCompletionParameters): Promise<string>;

  protected async formatResponse(
    data: unknown,
    params: ChatCompletionParameters,
    userId?: number,
  ): Promise<ProviderResponse> {
    const modelConfig = await this.findModelConfig(params);

    return await formatProviderResponse(this, data, {
      model: params.model,
      modalities: modelConfig?.modalities,
      storage: this.runtime.host.storage.forContext({
        env: params.env,
        user: params.context?.user,
      }),
      userId:
        userId ??
        (typeof params.context?.user?.id === "number" ? params.context?.user.id : undefined),
    });
  }

  protected async getParameterMapping(
    params: ChatCompletionParameters,
    storageService?: ProviderStorage | null,
    assetsUrl?: string,
  ): Promise<Record<string, unknown>> {
    if (this.isOpenAiCompatible) {
      return await this.defaultMapParameters(params, storageService, assetsUrl);
    }

    if (this.mapParameters) {
      return await this.mapParameters(params, storageService, assetsUrl);
    }

    return await this.defaultMapParameters(params, storageService, assetsUrl);
  }

  async getResponse(params: ChatCompletionParameters, userId?: number): Promise<ProviderResponse> {
    await this.validateParams(params);

    this.requireModel(params);
    const headers = await this.getHeaders(params);
    const modelConfig = await this.requireModelConfig(params);

    return this.track(params, userId, () =>
      this.performRequest(params, modelConfig, headers, userId),
    );
  }

  protected async resolveRequestTarget(
    params: ChatCompletionParameters,
    endpoint: string,
    headers: Record<string, string>,
  ): Promise<RequestTarget> {
    return resolveTransport({
      provider: this.name,
      endpoint,
      headers,
      env: params.env,
      isOpenAiCompatible: this.isOpenAiCompatible,
      directBaseUrl: this.directBaseUrl,
      userId: params.context?.user?.id,
      keyStore: this.runtime.host.keyStore(params.env),
    });
  }

  protected async performRequest(
    params: ChatCompletionParameters,
    modelConfig: ModelConfigItem,
    headers: Record<string, string>,
    userId?: number,
  ): Promise<ProviderResponse> {
    const storageService = this.runtime.host.storage.forEnv(params.env);
    const assetsUrl = params.env.API_BASE_URL || "";
    const body = await this.getParameterMapping(params, storageService, assetsUrl);
    const endpoint = await this.getEndpoint(params);
    const target = await this.resolveRequestTarget(params, endpoint, headers);
    const options = this.getFetchOptions(params, modelConfig);
    const data = await fetchAIResponse(this.name, target, body, options);

    if (detectStreaming(body, endpoint)) {
      return data;
    }

    return this.formatResponse(data, params, userId);
  }
}

import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { ProviderEnv } from "../../../env.js";
import type { ProviderStorage } from "../../../host.js";
import type { ProviderRuntime } from "../../../runtime.js";
import type { ChatCompletionParameters } from "../../../types/index.js";
import { compatibleAdapter, textSystemCompatibleAdapter } from "../adapters/openai.js";
import type { CompatibleChatProviderDefinition } from "../compatible-providers.js";
import { BaseProvider } from "./base.js";

const ENV_PLACEHOLDER = /\$\{([A-Z0-9_]+)\}/g;

function interpolateEndpointEnv(url: string, env: ProviderEnv, provider: string): string {
  return url.replace(ENV_PLACEHOLDER, (placeholder, key: string) => {
    const value = env[key];

    if (typeof value !== "string" || !value.trim()) {
      throw new AssistantError(
        `Missing ${key}, required by the ${provider} endpoint URL`,
        ErrorType.CONFIGURATION_ERROR,
      );
    }

    return value.trim();
  });
}

export class CompatibleChatProvider extends BaseProvider {
  supportsStreaming = true;
  readonly isOpenAiCompatible: boolean;

  constructor(
    runtime: ProviderRuntime,
    readonly name: string,
    private readonly definition: CompatibleChatProviderDefinition,
  ) {
    super(runtime);

    const { endpoint, textSystemPrompt } = definition;

    this.isOpenAiCompatible = "gateway" in endpoint && endpoint.gateway === "compat";
    this.adapter = textSystemPrompt ? textSystemCompatibleAdapter : compatibleAdapter;
  }

  protected getProviderKeyName(): string {
    return this.definition.apiKey;
  }

  protected validateParams(params: ChatCompletionParameters): void {
    void super.validateParams(params);

    if ("gateway" in this.definition.endpoint) {
      this.validateAiGatewayToken(params);
    }
  }

  protected async getEndpoint(params: ChatCompletionParameters): Promise<string> {
    const { endpoint } = this.definition;

    if ("gateway" in endpoint) {
      return endpoint.path;
    }

    const configuredUrl = endpoint.baseUrlEnvKey && params.env[endpoint.baseUrlEnvKey];
    const baseUrl =
      typeof configuredUrl === "string" && configuredUrl ? configuredUrl : endpoint.url;

    let env = params.env;

    if (baseUrl.includes("${")) {
      const { configuration } = await this.resolveStoredCredential(params);

      if (configuration) {
        env = { ...params.env, ...configuration };
      }
    }

    return `${interpolateEndpointEnv(baseUrl, env, this.name)}/chat/completions`;
  }

  protected async getHeaders(params: ChatCompletionParameters): Promise<Record<string, string>> {
    const apiKey = await this.getConfiguredApiKey(params);
    const { apiKeyHeader, endpoint } = this.definition;

    if (!("gateway" in endpoint)) {
      return { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" };
    }

    const headers = this.buildAiGatewayHeaders(params, apiKey);

    if (!apiKeyHeader) {
      return headers;
    }

    const { Authorization: _authorization, ...gatewayHeaders } = headers;

    return { ...gatewayHeaders, [apiKeyHeader]: apiKey };
  }

  async defaultMapParameters(
    params: ChatCompletionParameters,
    storageService?: ProviderStorage | null,
    assetsUrl?: string,
  ): Promise<Record<string, any>> {
    return {
      ...(await super.defaultMapParameters(params, storageService, assetsUrl)),
      ...this.definition.body,
    };
  }
}

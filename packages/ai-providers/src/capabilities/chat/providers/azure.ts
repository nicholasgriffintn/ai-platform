import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { ProviderStorage } from "../../../host.js";
import type { ChatCompletionParameters } from "../../../types/index.js";
import { parseDelimitedCredentials } from "../../../utils/helpers.js";
import { compatibleAdapter } from "../adapters/openai.js";
import { BaseProvider } from "./base.js";

const CREDENTIAL_DELIMITER = "::@@::";
const DEFAULT_API_VERSION = "2023-05-15";

export class AzureOpenAIProvider extends BaseProvider {
  name = "azure-openai";
  supportsStreaming = true;
  isOpenAiCompatible = false;
  adapter = compatibleAdapter;

  protected getProviderKeyName(): string {
    return "AZURE_API_KEY";
  }

  private async resolveAzureCredentials(
    params: ChatCompletionParameters,
  ): Promise<{ resourceName: string; apiVersion: string; token: string }> {
    const rawKey = await this.getApiKey(params, params.context?.user?.id);

    if (!rawKey.includes(CREDENTIAL_DELIMITER)) {
      if (!params.env.AZURE_RESOURCE_NAME) {
        throw new AssistantError(
          "Missing AZURE_RESOURCE_NAME for Azure provider",
          ErrorType.CONFIGURATION_ERROR,
        );
      }

      return {
        resourceName: params.env.AZURE_RESOURCE_NAME,
        apiVersion: params.env.AZURE_API_VERSION || DEFAULT_API_VERSION,
        token: rawKey,
      };
    }

    const [resourceName, apiVersion, token] = parseDelimitedCredentials(
      rawKey,
      CREDENTIAL_DELIMITER,
      3,
      "Invalid Azure credentials format",
    );

    if (!resourceName || !apiVersion || !token) {
      throw new AssistantError("Invalid Azure credentials format", ErrorType.CONFIGURATION_ERROR);
    }

    return { resourceName, apiVersion, token };
  }

  protected async getEndpoint(params: ChatCompletionParameters): Promise<string> {
    const { resourceName, apiVersion } = await this.resolveAzureCredentials(params);

    return `${resourceName}/${params.model}/chat/completions?api-version=${apiVersion}`;
  }

  async mapParameters(
    params: ChatCompletionParameters,
    storageService?: ProviderStorage | null,
    assetsUrl?: string,
  ): Promise<Record<string, unknown>> {
    const { model: _model, ...body } = await this.defaultMapParameters(
      params,
      storageService,
      assetsUrl,
    );

    return body;
  }

  protected getAuthHeaders(apiKey: string): Record<string, string> {
    return { "api-key": apiKey };
  }

  protected async getHeaders(params: ChatCompletionParameters): Promise<Record<string, string>> {
    const { token } = await this.resolveAzureCredentials(params);

    return this.buildHeaders(params, token);
  }
}

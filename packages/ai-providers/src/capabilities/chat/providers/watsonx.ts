import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { ProviderStorage } from "../../../host.js";
import type { ChatCompletionParameters } from "../../../types/index.js";
import { createAccessTokenCache, requestOAuthToken } from "../../../utils/access-tokens.js";
import { compatibleAdapter } from "../adapters/openai.js";
import { BaseProvider } from "./base.js";

const IAM_TOKEN_URL = "https://iam.cloud.ibm.com/identity/token";
const IAM_GRANT_TYPE = "urn:ibm:params:oauth:grant-type:apikey";
const DEFAULT_REGION = "us-south";
const API_VERSION = "2024-10-08";
const TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000;

const iamToken = createAccessTokenCache(TOKEN_REFRESH_MARGIN_MS);

export class WatsonxProvider extends BaseProvider {
  name = "watsonx";
  supportsStreaming = true;
  isOpenAiCompatible = false;
  adapter = compatibleAdapter;

  protected supportsStreamUsageOption = false;

  protected getProviderKeyName(): string {
    return "WATSONX_AI_APIKEY";
  }

  protected async validateParams(params: ChatCompletionParameters): Promise<void> {
    void super.validateParams(params);
    const { configuration } = await this.resolveStoredCredential(params);

    this.getProjectId(params, configuration);
  }

  private getRegion(
    params: ChatCompletionParameters,
    configuration: Record<string, string> | null,
  ): string {
    const region = configuration?.WATSONX_REGION ?? params.env.WATSONX_REGION;

    return typeof region === "string" && region ? region : DEFAULT_REGION;
  }

  private getProjectId(
    params: ChatCompletionParameters,
    configuration: Record<string, string> | null,
  ): string {
    const projectId = configuration?.WATSONX_AI_PROJECT_ID ?? params.env.WATSONX_AI_PROJECT_ID;

    if (typeof projectId !== "string" || !projectId) {
      throw new AssistantError(
        "Missing WATSONX_AI_PROJECT_ID for watsonx",
        ErrorType.CONFIGURATION_ERROR,
      );
    }

    return projectId;
  }

  private async getIamToken(params: ChatCompletionParameters): Promise<string> {
    const apiKey = await this.getConfiguredApiKey(params);
    const { token } = await iamToken(apiKey, () =>
      requestOAuthToken(IAM_TOKEN_URL, { grant_type: IAM_GRANT_TYPE, apikey: apiKey }, this.name),
    );

    return token;
  }

  protected async getEndpoint(params: ChatCompletionParameters): Promise<string> {
    const { configuration } = await this.resolveStoredCredential(params);

    return `https://${this.getRegion(params, configuration)}.ml.cloud.ibm.com/ml/v1/text/chat?version=${API_VERSION}`;
  }

  protected async getHeaders(params: ChatCompletionParameters): Promise<Record<string, string>> {
    return this.buildHeaders(params, await this.getIamToken(params));
  }

  async mapParameters(
    params: ChatCompletionParameters,
    storageService?: ProviderStorage | null,
    assetsUrl?: string,
  ): Promise<Record<string, any>> {
    const { configuration } = await this.resolveStoredCredential(params);
    const {
      model,
      version: _version,
      ...rest
    } = await this.defaultMapParameters(params, storageService, assetsUrl);

    return {
      ...rest,
      model_id: model,
      project_id: this.getProjectId(params, configuration),
    };
  }
}

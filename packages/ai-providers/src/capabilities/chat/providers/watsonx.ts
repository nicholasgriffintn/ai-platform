import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { ProviderStorage } from "../../../host.js";
import type { ChatCompletionParameters } from "../../../types/index.js";
import { compatibleAdapter } from "../adapters/openai.js";
import { BaseProvider } from "./base.js";

const IAM_TOKEN_URL = "https://iam.cloud.ibm.com/identity/token";
const IAM_GRANT_TYPE = "urn:ibm:params:oauth:grant-type:apikey";
const DEFAULT_REGION = "us-south";
const API_VERSION = "2024-10-08";
const DEFAULT_TOKEN_EXPIRES_IN_SECONDS = 3600;
/** Refresh the IAM token this far ahead of its expiry. */
const TOKEN_EXPIRY_MARGIN_MS = 5 * 60 * 1000;

interface IamTokenCacheEntry {
  token: string;
  expiresAt: number;
}

const iamTokenCache = new Map<string, IamTokenCacheEntry>();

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
    const cached = iamTokenCache.get(apiKey);
    const now = Date.now();

    if (cached && cached.expiresAt - TOKEN_EXPIRY_MARGIN_MS > now) {
      return cached.token;
    }

    const response = await fetch(IAM_TOKEN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: new URLSearchParams({
        grant_type: IAM_GRANT_TYPE,
        apikey: apiKey,
      }).toString(),
    });

    if (!response.ok) {
      throw new AssistantError(
        `Failed to exchange the watsonx API key for an IAM token: ${response.statusText}`,
        ErrorType.PROVIDER_ERROR,
        response.status,
      );
    }

    const data = (await response.json()) as {
      access_token?: string;
      expires_in?: number;
    };

    if (typeof data.access_token !== "string" || !data.access_token) {
      throw new AssistantError(
        "IBM Cloud IAM token response did not include an access token",
        ErrorType.PROVIDER_ERROR,
        response.status,
      );
    }

    const expiresInSeconds =
      typeof data.expires_in === "number" && data.expires_in > 0
        ? data.expires_in
        : DEFAULT_TOKEN_EXPIRES_IN_SECONDS;

    iamTokenCache.set(apiKey, {
      token: data.access_token,
      expiresAt: now + expiresInSeconds * 1000,
    });

    return data.access_token;
  }

  protected async getEndpoint(params: ChatCompletionParameters): Promise<string> {
    const { configuration } = await this.resolveStoredCredential(params);

    return `https://${this.getRegion(params, configuration)}.ml.cloud.ibm.com/ml/v1/text/chat?version=${API_VERSION}`;
  }

  protected async getHeaders(params: ChatCompletionParameters): Promise<Record<string, string>> {
    const token = await this.getIamToken(params);

    return {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };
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

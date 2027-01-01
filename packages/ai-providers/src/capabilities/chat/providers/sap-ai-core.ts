import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { ChatCompletionParameters } from "../../../types/index.js";
import { requireStoredConfigurationValue } from "../../../utils/helpers.js";
import { compatibleAdapter } from "../adapters/openai.js";
import { BaseProvider } from "./base.js";

const SAP_AI_CORE_API_VERSION = "2024-02-01";
const DEFAULT_RESOURCE_GROUP = "default";
const DEFAULT_TOKEN_EXPIRES_IN_SECONDS = 3600;
const TOKEN_EXPIRY_BUFFER_MS = 60_000;

interface SapAiCoreServiceKey {
  clientid: string;
  clientsecret: string;
  url: string;
  apiurl: string;
}

interface SapAiCoreTokenResponse {
  access_token?: string;
  expires_in?: number;
}

interface CachedToken {
  token: string;
  expiresAt: number;
}

const tokenCache = new Map<string, CachedToken>();

export class SapAiCoreProvider extends BaseProvider {
  name = "sap-ai-core";
  supportsStreaming = true;
  isOpenAiCompatible = false;
  adapter = compatibleAdapter;

  protected getProviderKeyName(): string {
    return "AICORE_SERVICE_KEY";
  }

  private async resolveServiceKey(params: ChatCompletionParameters): Promise<SapAiCoreServiceKey> {
    const { rawKey, configuration } = await this.resolveStoredCredential(params);
    const serviceKeyJson = configuration
      ? requireStoredConfigurationValue(configuration, "AICORE_SERVICE_KEY", this.name)
      : rawKey;

    let parsed: unknown;

    try {
      parsed = JSON.parse(serviceKeyJson);
    } catch {
      throw new AssistantError(
        "AICORE_SERVICE_KEY is not valid JSON",
        ErrorType.CONFIGURATION_ERROR,
      );
    }

    const serviceKey = parsed as Record<string, unknown> | null;
    const clientid = serviceKey?.clientid;
    const clientsecret = serviceKey?.clientsecret;
    const url = serviceKey?.url;
    const apiurl = serviceKey?.apiurl;

    if (
      typeof clientid !== "string" ||
      !clientid ||
      typeof clientsecret !== "string" ||
      !clientsecret ||
      typeof url !== "string" ||
      !url ||
      typeof apiurl !== "string" ||
      !apiurl
    ) {
      throw new AssistantError(
        "AICORE_SERVICE_KEY must be a service key JSON object with clientid, clientsecret, url and apiurl",
        ErrorType.CONFIGURATION_ERROR,
      );
    }

    return {
      clientid,
      clientsecret,
      url: url.replace(/\/+$/, ""),
      apiurl: apiurl.replace(/\/+$/, ""),
    };
  }

  private resolveDeploymentId(
    params: ChatCompletionParameters,
    configuration: Record<string, string> | null,
  ): string {
    const deploymentId = configuration?.AICORE_DEPLOYMENT_ID ?? params.env.AICORE_DEPLOYMENT_ID;

    if (typeof deploymentId !== "string" || !deploymentId) {
      throw new AssistantError(
        "Missing AICORE_DEPLOYMENT_ID for SAP AI Core provider",
        ErrorType.CONFIGURATION_ERROR,
      );
    }

    return deploymentId;
  }

  private resolveResourceGroup(
    params: ChatCompletionParameters,
    configuration: Record<string, string> | null,
  ): string {
    const resourceGroup = configuration?.AICORE_RESOURCE_GROUP ?? params.env.AICORE_RESOURCE_GROUP;

    return typeof resourceGroup === "string" && resourceGroup
      ? resourceGroup
      : DEFAULT_RESOURCE_GROUP;
  }

  private async getAccessToken(serviceKey: SapAiCoreServiceKey): Promise<string> {
    const cacheKey = `${serviceKey.url}:${serviceKey.clientid}`;
    const now = Date.now();
    const cached = tokenCache.get(cacheKey);

    if (cached && cached.expiresAt - TOKEN_EXPIRY_BUFFER_MS > now) {
      return cached.token;
    }

    const response = await fetch(`${serviceKey.url}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: serviceKey.clientid,
        client_secret: serviceKey.clientsecret,
      }).toString(),
    });

    if (!response.ok) {
      throw new AssistantError(
        `Failed to fetch SAP AI Core access token: ${response.statusText}`,
        ErrorType.PROVIDER_ERROR,
        response.status,
      );
    }

    const data = (await response.json()) as SapAiCoreTokenResponse;

    if (!data.access_token) {
      throw new AssistantError(
        "SAP AI Core token response did not include an access token",
        ErrorType.PROVIDER_ERROR,
      );
    }

    const expiresIn =
      typeof data.expires_in === "number" && data.expires_in > 0
        ? data.expires_in
        : DEFAULT_TOKEN_EXPIRES_IN_SECONDS;

    tokenCache.set(cacheKey, {
      token: data.access_token,
      expiresAt: now + expiresIn * 1000,
    });

    return data.access_token;
  }

  protected async getEndpoint(params: ChatCompletionParameters): Promise<string> {
    const { configuration } = await this.resolveStoredCredential(params);
    const serviceKey = await this.resolveServiceKey(params);
    const deploymentId = this.resolveDeploymentId(params, configuration);

    return `${serviceKey.apiurl}/v2/inference/deployments/${deploymentId}/chat/completions?api-version=${SAP_AI_CORE_API_VERSION}`;
  }

  protected async getHeaders(params: ChatCompletionParameters): Promise<Record<string, string>> {
    const { configuration } = await this.resolveStoredCredential(params);
    const serviceKey = await this.resolveServiceKey(params);
    const accessToken = await this.getAccessToken(serviceKey);

    return {
      Authorization: `Bearer ${accessToken}`,
      "AI-Resource-Group": this.resolveResourceGroup(params, configuration),
      "Content-Type": "application/json",
    };
  }
}

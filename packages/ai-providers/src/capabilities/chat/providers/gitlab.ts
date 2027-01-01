import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { ChatCompletionParameters } from "../../../types/index.js";
import { formatProviderError } from "../../../utils/errors.js";
import { compatibleAdapter } from "../adapters/openai.js";
import { BaseProvider } from "./base.js";

const DEFAULT_INSTANCE_URL = "https://gitlab.com";
const DEFAULT_AI_GATEWAY_URL = "https://cloud.gitlab.com";
const DIRECT_ACCESS_TOKEN_TTL_MS = 25 * 60 * 1000;

interface GitLabDirectAccessToken {
  headers: Record<string, string>;
  token: string;
}

interface GitLabDirectAccessCacheEntry extends GitLabDirectAccessToken {
  expiresAt: number;
}

const directAccessTokenCache = new Map<string, GitLabDirectAccessCacheEntry>();

function resolveBaseUrl(value: unknown, fallback: string): string {
  const url = typeof value === "string" && value.trim() ? value.trim() : fallback;

  return url.replace(/\/+$/, "");
}

export class GitLabDuoProvider extends BaseProvider {
  name = "gitlab";
  supportsStreaming = true;
  isOpenAiCompatible = false;
  adapter = compatibleAdapter;

  protected getProviderKeyName(): string {
    return "GITLAB_TOKEN";
  }

  private getInstanceUrl(params: ChatCompletionParameters): string {
    return resolveBaseUrl(params.env.GITLAB_INSTANCE_URL, DEFAULT_INSTANCE_URL);
  }

  private getAiGatewayUrl(params: ChatCompletionParameters): string {
    return resolveBaseUrl(params.env.GITLAB_AI_GATEWAY_URL, DEFAULT_AI_GATEWAY_URL);
  }

  private async getDirectAccessToken(
    params: ChatCompletionParameters,
  ): Promise<GitLabDirectAccessToken> {
    const instanceUrl = this.getInstanceUrl(params);
    const apiKey = await this.getApiKey(params, params.context?.user?.id);
    const cacheKey = `${instanceUrl}:${apiKey}`;
    const cached = directAccessTokenCache.get(cacheKey);

    if (cached && cached.expiresAt > Date.now()) {
      return cached;
    }

    const response = await fetch(`${instanceUrl}/api/v4/ai/third_party_agents/direct_access`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({}),
    });

    if (!response.ok) {
      throw new AssistantError(
        await formatProviderError(response, "Failed to get GitLab Duo direct access token"),
        ErrorType.PROVIDER_ERROR,
        response.status,
      );
    }

    const data = (await response.json()) as Partial<GitLabDirectAccessToken>;

    if (
      typeof data.token !== "string" ||
      !data.token ||
      !data.headers ||
      typeof data.headers !== "object"
    ) {
      throw new AssistantError(
        "GitLab Duo direct access response did not include a token and headers",
        ErrorType.PROVIDER_ERROR,
        response.status,
      );
    }

    const entry: GitLabDirectAccessCacheEntry = {
      headers: data.headers,
      token: data.token,
      expiresAt: Date.now() + DIRECT_ACCESS_TOKEN_TTL_MS,
    };

    directAccessTokenCache.set(cacheKey, entry);

    return entry;
  }

  protected async getEndpoint(params: ChatCompletionParameters): Promise<string> {
    return `${this.getAiGatewayUrl(params)}/ai/v1/proxy/openai/v1/chat/completions`;
  }

  protected async getHeaders(params: ChatCompletionParameters): Promise<Record<string, string>> {
    const { headers, token } = await this.getDirectAccessToken(params);
    const { "x-api-key": _xApiKey, ...gatewayHeaders } = headers;

    return {
      ...gatewayHeaders,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };
  }
}

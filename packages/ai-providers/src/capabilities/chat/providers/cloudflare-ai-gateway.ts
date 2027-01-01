import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { hasHostUserProviderApiKey } from "../../../credentials.js";
import { resolveAiGatewayId } from "../../../gateway.js";
import type { ChatCompletionParameters } from "../../../types/index.js";
import { compatibleAdapter } from "../adapters/openai.js";
import { BaseProvider } from "./base.js";

const GATEWAY_API_BASE_URL = "https://gateway.ai.cloudflare.com/v1";

interface ResolvedGateway {
  url: string;
  headers: Record<string, string>;
}

export class CloudflareAiGatewayProvider extends BaseProvider {
  name = "cloudflare-ai-gateway";
  supportsStreaming = true;
  isOpenAiCompatible = false;
  adapter = compatibleAdapter;

  private gatewayCache = new WeakMap<ChatCompletionParameters, Promise<ResolvedGateway>>();

  protected getProviderKeyName(): string {
    return "CLOUDFLARE_API_TOKEN";
  }

  private resolveGateway(params: ChatCompletionParameters): Promise<ResolvedGateway> {
    let cached = this.gatewayCache.get(params);

    if (!cached) {
      cached = this.resolveGatewayUncached(params);
      this.gatewayCache.set(params, cached);
    }

    return cached;
  }

  private async resolveGatewayUncached(params: ChatCompletionParameters): Promise<ResolvedGateway> {
    const { env } = params;
    const userConfigured = await hasHostUserProviderApiKey(this.runtime.host, {
      env,
      user: params.context?.user,
      providerName: this.name,
    });

    if (userConfigured || params.credentialAuthority === "byok") {
      const { configuration } = await this.resolveStoredCredential(params);
      const token = await this.getConfiguredApiKey(params);
      const accountId = configuration?.CLOUDFLARE_ACCOUNT_ID;
      const gatewayId = configuration?.CLOUDFLARE_GATEWAY_ID;

      if (!accountId || !gatewayId) {
        throw new AssistantError(
          "Your AI gateway configuration requires CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_GATEWAY_ID. Reconfigure the AI gateway in your profile.",
          ErrorType.CONFIGURATION_ERROR,
        );
      }

      return {
        url: `${GATEWAY_API_BASE_URL}/${accountId}/${gatewayId}/compat`,
        headers: {
          "cf-aig-authorization": `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      };
    }

    if (env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_GATEWAY_ID && env.CLOUDFLARE_API_TOKEN) {
      return {
        url: `${GATEWAY_API_BASE_URL}/${env.CLOUDFLARE_ACCOUNT_ID}/${env.CLOUDFLARE_GATEWAY_ID}/compat`,
        headers: {
          "cf-aig-authorization": `Bearer ${env.CLOUDFLARE_API_TOKEN}`,
          "Content-Type": "application/json",
        },
      };
    }

    if (env.AI) {
      const base = await env.AI.gateway(resolveAiGatewayId()).getUrl("compat");

      return {
        url: base,
        headers: {
          "cf-aig-authorization": env.AI_GATEWAY_TOKEN || "",
          "Content-Type": "application/json",
        },
      };
    }

    if (env.CLOUDFLARE_ACCOUNT_ID || env.CLOUDFLARE_GATEWAY_ID || env.CLOUDFLARE_API_TOKEN) {
      throw new AssistantError(
        "Platform AI gateway configuration requires CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_GATEWAY_ID and CLOUDFLARE_API_TOKEN.",
        ErrorType.CONFIGURATION_ERROR,
      );
    }

    throw new AssistantError(
      "cloudflare-ai-gateway is not configured. Configure an AI gateway in your profile, or ask the platform operator to configure the AI binding or platform credentials.",
      ErrorType.CONFIGURATION_ERROR,
    );
  }

  protected async getEndpoint(params: ChatCompletionParameters): Promise<string> {
    const gateway = await this.resolveGateway(params);

    return `${gateway.url}/chat/completions`;
  }

  protected async getHeaders(params: ChatCompletionParameters): Promise<Record<string, string>> {
    const gateway = await this.resolveGateway(params);

    return gateway.headers;
  }
}

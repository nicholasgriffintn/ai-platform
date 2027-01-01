import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { ChatCompletionParameters } from "../../../types/index.js";
import { compatibleAdapter } from "../adapters/openai.js";
import { BaseProvider } from "./base.js";

const GATEWAY_API_BASE_URL = "https://gateway.ai.cloudflare.com/v1";

export class CloudflareAiGatewayProvider extends BaseProvider {
  name = "cloudflare-ai-gateway";
  supportsStreaming = true;
  isOpenAiCompatible = false;
  adapter = compatibleAdapter;

  protected getProviderKeyName(): string {
    return "CLOUDFLARE_API_TOKEN";
  }

  private getGatewayUrl(
    params: ChatCompletionParameters,
    configuration: Record<string, string> | null,
  ): string {
    const accountId = configuration?.CLOUDFLARE_ACCOUNT_ID ?? params.env.CLOUDFLARE_ACCOUNT_ID;
    const gatewayId = configuration?.CLOUDFLARE_GATEWAY_ID ?? params.env.CLOUDFLARE_GATEWAY_ID;

    if (typeof accountId !== "string" || !accountId.trim()) {
      throw new AssistantError(
        "Missing CLOUDFLARE_ACCOUNT_ID for cloudflare-ai-gateway",
        ErrorType.CONFIGURATION_ERROR,
      );
    }

    if (typeof gatewayId !== "string" || !gatewayId.trim()) {
      throw new AssistantError(
        "Missing CLOUDFLARE_GATEWAY_ID for cloudflare-ai-gateway",
        ErrorType.CONFIGURATION_ERROR,
      );
    }

    return `${GATEWAY_API_BASE_URL}/${accountId.trim()}/${gatewayId.trim()}/compat`;
  }

  protected async getEndpoint(params: ChatCompletionParameters): Promise<string> {
    const { configuration } = await this.resolveStoredCredential(params);

    return `${this.getGatewayUrl(params, configuration)}/chat/completions`;
  }

  protected async getHeaders(params: ChatCompletionParameters): Promise<Record<string, string>> {
    const token = await this.getConfiguredApiKey(params);

    return {
      "cf-aig-authorization": `Bearer ${token}`,
      "Content-Type": "application/json",
    };
  }
}

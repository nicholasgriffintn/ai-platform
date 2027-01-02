import { providerNotConfigured, resolveProviderConfiguration } from "../../../credentials.js";
import {
  gatewayUrl,
  resolvePlatformGateway,
  USER_GATEWAY_KEYS,
  USER_GATEWAY_PROVIDER,
} from "../../../transport.js";
import type { ChatCompletionParameters } from "../../../types/index.js";
import { compatibleAdapter } from "../adapters/openai.js";
import { BaseProvider } from "./base.js";

interface ResolvedGateway {
  url: string;
  headers: Record<string, string>;
}

export class CloudflareAiGatewayProvider extends BaseProvider {
  name = USER_GATEWAY_PROVIDER;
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
    const configuration = await resolveProviderConfiguration(
      this.runtime.host,
      { env, user: params.context?.user, credentialAuthority: params.credentialAuthority },
      USER_GATEWAY_PROVIDER,
      USER_GATEWAY_KEYS,
    );

    if (configuration) {
      return {
        url: gatewayUrl(
          configuration.CLOUDFLARE_ACCOUNT_ID,
          configuration.CLOUDFLARE_GATEWAY_ID,
          "compat",
        ),
        headers: {
          "cf-aig-authorization": `Bearer ${configuration.CLOUDFLARE_API_TOKEN}`,
          "Content-Type": "application/json",
        },
      };
    }

    const platformGateway = await resolvePlatformGateway(env, "compat");

    if (platformGateway) {
      return {
        url: platformGateway.url,
        headers: {
          "cf-aig-authorization": platformGateway.authorization ?? "",
          "Content-Type": "application/json",
        },
      };
    }

    throw providerNotConfigured(env, USER_GATEWAY_PROVIDER, USER_GATEWAY_KEYS);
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

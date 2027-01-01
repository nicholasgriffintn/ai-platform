import { getAiGatewayMetadataHeaders, getAiGatewayCacheHeaders } from "../../../gateway.js";
import type { ChatCompletionParameters } from "../../../types/index.js";
import { cohereAdapter } from "../adapters/cohere.js";
import { BaseProvider } from "./base.js";

export class CohereProvider extends BaseProvider {
  name = "cohere";
  supportsStreaming = true;
  isOpenAiCompatible = false;
  adapter = cohereAdapter;

  protected supportsStreamUsageOption = false;

  protected getProviderKeyName(): string {
    return "COHERE_API_KEY";
  }

  protected validateParams(params: ChatCompletionParameters): void {
    void super.validateParams(params);
    this.validateAiGatewayToken(params);
  }

  protected async getEndpoint(): Promise<string> {
    return "/v2/chat";
  }

  protected async getHeaders(params: ChatCompletionParameters): Promise<Record<string, string>> {
    const apiKey = await this.getApiKey(params, params.context?.user?.id);

    return {
      "cf-aig-authorization": params.env.AI_GATEWAY_TOKEN || "",
      Authorization: `Key ${apiKey}`,
      "Content-Type": "application/json",
      "cf-aig-metadata": JSON.stringify(getAiGatewayMetadataHeaders(params)),
      ...getAiGatewayCacheHeaders(params),
    };
  }
}

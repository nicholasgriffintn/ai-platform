import { cohereAdapter } from "../adapters/cohere.js";
import { BaseProvider } from "./base.js";

export class CohereProvider extends BaseProvider {
  name = "cohere";
  supportsStreaming = true;
  isOpenAiCompatible = false;
  protected directBaseUrl = "https://api.cohere.com";
  adapter = cohereAdapter;

  protected supportsStreamUsageOption = false;

  protected getProviderKeyName(): string {
    return "COHERE_API_KEY";
  }

  protected async getEndpoint(): Promise<string> {
    return "/v2/chat";
  }

  protected getAuthHeaders(apiKey: string): Record<string, string> {
    return { Authorization: `Key ${apiKey}` };
  }
}

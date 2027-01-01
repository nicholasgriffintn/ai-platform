import { AnthropicCompatibleProvider } from "./anthropic-compatible.js";

export class KimiForCodingProvider extends AnthropicCompatibleProvider {
  name = "kimi-for-coding";
  protected readonly baseUrl = "https://api.kimi.com/coding/v1";

  protected getProviderKeyName(): string {
    return "KIMI_API_KEY";
  }
}

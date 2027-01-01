import { AnthropicCompatibleProvider } from "./anthropic-compatible.js";

export class ThinkingMachinesProvider extends AnthropicCompatibleProvider {
  name = "thinkingmachines";
  protected readonly baseUrl =
    "https://tinker.thinkingmachines.dev/services/tinker-prod/anthropic/api/v1";

  protected getProviderKeyName(): string {
    return "TINKER_API_KEY";
  }
}

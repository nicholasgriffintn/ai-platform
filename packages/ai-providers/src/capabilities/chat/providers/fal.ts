import type { ProviderStorage } from "../../../host.js";
import { buildInputSchemaInput } from "../../../input-schema.js";
import type { ChatCompletionParameters, Message } from "../../../types/index.js";
import { predictionAdapter } from "../adapters/prediction.js";
import { BaseProvider } from "./base.js";

function flattenTranscript(messages: Message[]): string {
  return messages
    .map((message) => {
      const content =
        typeof message.content === "string"
          ? message.content
          : Array.isArray(message.content)
            ? message.content.map((part) => (part.type === "text" ? part.text : "")).join("")
            : "";

      return `${message.role}: ${content}`;
    })
    .join("\n");
}

export class FalAIProvider extends BaseProvider {
  name = "fal";
  supportsStreaming = false;
  isOpenAiCompatible = false;
  protected directBaseUrl = "https://fal.run";
  adapter = predictionAdapter;

  protected getProviderKeyName(): string {
    return "FAL_KEY";
  }

  protected async getEndpoint(params: ChatCompletionParameters): Promise<string> {
    return this.requireModel(params);
  }

  protected getAuthHeaders(apiKey: string): Record<string, string> {
    return { Authorization: `Key ${apiKey}` };
  }

  async mapParameters(
    params: ChatCompletionParameters,
    _storageService?: ProviderStorage | null,
    _assetsUrl?: string,
  ): Promise<Record<string, any>> {
    const modelConfig = await this.requireModelConfig(params);

    const { input } = buildInputSchemaInput(params, modelConfig);

    if (typeof input === "object" && !("prompt" in input)) {
      const fallbackPrompt = flattenTranscript(params.messages ?? []);

      if (fallbackPrompt) {
        input.prompt = fallbackPrompt;
      }
    }

    return input as Record<string, any>;
  }
}

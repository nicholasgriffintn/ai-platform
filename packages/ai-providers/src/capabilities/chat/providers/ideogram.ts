import type { ProviderStorage } from "../../../host.js";
import { buildInputSchemaInput } from "../../../input-schema.js";
import type { ChatCompletionParameters } from "../../../types/index.js";
import { predictionAdapter } from "../adapters/prediction.js";
import { BaseProvider } from "./base.js";

export class IdeogramProvider extends BaseProvider {
  name = "ideogram";
  supportsStreaming = false;
  isOpenAiCompatible = false;
  protected directBaseUrl = "https://api.ideogram.ai";
  adapter = predictionAdapter;

  protected getProviderKeyName(): string {
    return "IDEOGRAM_API_KEY";
  }

  protected async getEndpoint(): Promise<string> {
    return "v1/ideogram-v3/generate";
  }

  protected getAuthHeaders(apiKey: string): Record<string, string> {
    return { "Api-Key": apiKey };
  }

  async mapParameters(
    params: ChatCompletionParameters,
    _storageService?: ProviderStorage | null,
    _assetsUrl?: string,
  ): Promise<Record<string, any>> {
    const modelConfig = await this.requireModelConfig(params);

    const { input } = buildInputSchemaInput(params, modelConfig);

    const payload: Record<string, any> =
      typeof input === "object" && input !== null ? { ...input } : { prompt: input };

    if (payload.model === undefined) {
      payload.model = modelConfig.matchingModel;
    }

    return payload;
  }
}

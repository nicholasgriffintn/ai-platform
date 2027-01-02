import { omitUndefinedValues } from "@ngriffin_uk/polychat-utility-server/objects";

import type { ProviderStorage } from "../../../host.js";
import { getToolsForProvider } from "../../../parameters.js";
import type { ChatCompletionParameters } from "../../../types/index.js";
import {
  buildGoogleStudioGenerationConfig,
  buildGoogleStudioSystemInstruction,
  buildGoogleStudioToolConfig,
  buildGoogleStudioTools,
  formatGoogleStudioContents,
  getGoogleSafetySettings,
  resolveGoogleStudioSystemPrompt,
} from "../../../utils/googleStudio.js";
import { googleAdapter } from "../adapters/google.js";
import { BaseProvider } from "./base.js";

export class GoogleStudioProvider extends BaseProvider {
  name = "google-ai-studio";
  supportsStreaming = true;
  isOpenAiCompatible = false;
  protected directBaseUrl = "https://generativelanguage.googleapis.com";
  adapter = googleAdapter;

  protected getProviderKeyName(): string {
    return "GOOGLE_STUDIO_API_KEY";
  }

  protected async getEndpoint(params: ChatCompletionParameters): Promise<string> {
    if (params.stream) {
      return `v1beta/models/${params.model}:streamGenerateContent?alt=sse`;
    }

    return `v1beta/models/${params.model}:generateContent`;
  }

  protected getAuthHeaders(apiKey: string): Record<string, string> {
    return { "x-goog-api-key": apiKey };
  }

  async mapParameters(
    params: ChatCompletionParameters,
    _storageService?: ProviderStorage | null,
    _assetsUrl?: string,
  ): Promise<Record<string, any>> {
    const modelConfig = await this.requireModelConfig(params);

    const toolsParams = getToolsForProvider(params, modelConfig, this.name);
    const providerParams = {
      ...params,
      tools: toolsParams.tools ?? params.tools,
    };

    return omitUndefinedValues({
      model: params.model,
      contents: formatGoogleStudioContents(providerParams),
      tools: buildGoogleStudioTools(providerParams, modelConfig),
      toolConfig: buildGoogleStudioToolConfig(providerParams, modelConfig),
      systemInstruction: buildGoogleStudioSystemInstruction(
        resolveGoogleStudioSystemPrompt(providerParams),
      ),
      safetySettings: getGoogleSafetySettings(modelConfig),
      generationConfig: buildGoogleStudioGenerationConfig(providerParams, modelConfig),
    });
  }
}

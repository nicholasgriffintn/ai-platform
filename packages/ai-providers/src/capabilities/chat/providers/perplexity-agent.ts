import type { ProviderStorage } from "../../../host.js";
import { createStreamingParameters, getToolsForProvider } from "../../../parameters.js";
import type { ChatCompletionParameters } from "../../../types/index.js";
import { buildPerplexityAgentBody } from "../../../utils/perplexityAgent.js";
import { resolvePrivateAssetUrls } from "../../../utils/privateAssets.js";
import { compatibleAdapter } from "../adapters/openai.js";
import { BaseProvider } from "./base.js";

const AGENT_ENDPOINT = "https://api.perplexity.ai/v1/agent";

export class PerplexityAgentProvider extends BaseProvider {
  name = "perplexity-agent";
  supportsStreaming = true;
  isOpenAiCompatible = false;
  adapter = compatibleAdapter;

  protected getProviderKeyName(): string {
    return "PERPLEXITY_API_KEY";
  }

  protected async getEndpoint(): Promise<string> {
    return AGENT_ENDPOINT;
  }

  async mapParameters(
    params: ChatCompletionParameters,
    storageService?: ProviderStorage | null,
    assetsUrl?: string,
  ): Promise<Record<string, any>> {
    const modelConfig = await this.requireModelConfig(params);

    const providerParams = storageService
      ? await resolvePrivateAssetUrls({ params, storageService, assetsUrl })
      : params;
    const toolsParams = getToolsForProvider(providerParams, modelConfig, this.name);

    return buildPerplexityAgentBody(
      providerParams,
      modelConfig,
      toolsParams.tools || [],
      createStreamingParameters(modelConfig, this.supportsStreaming, providerParams.stream, {
        includeUsage: false,
      }),
    );
  }
}

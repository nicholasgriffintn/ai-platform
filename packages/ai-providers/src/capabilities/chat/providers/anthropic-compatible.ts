import { shouldEnableProviderThinking } from "@ngriffin_uk/polychat-ai-models";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { omitUndefinedValues } from "@ngriffin_uk/polychat-utility-server/objects";

import type { ProviderStorage } from "../../../host.js";
import {
  calculateReasoningBudget,
  createCommonParameters,
  getToolsForProvider,
  shouldEnableStreaming,
} from "../../../parameters.js";
import type { ChatCompletionParameters } from "../../../types/index.js";
import { limitAnthropicCacheControlBlocks } from "../../../utils/anthropicCacheControl.js";
import { buildAnthropicToolChoice } from "../../../utils/anthropicTools.js";
import { resolvePrivateAssetUrls } from "../../../utils/privateAssets.js";
import { anthropicCompatibleAdapter } from "../adapters/anthropic.js";
import { BaseProvider } from "./base.js";

export abstract class AnthropicCompatibleProvider extends BaseProvider {
  protected abstract readonly baseUrl: string;
  supportsStreaming = true;
  isOpenAiCompatible = false;
  adapter = anthropicCompatibleAdapter;

  protected async getEndpoint(): Promise<string> {
    return `${this.baseUrl}/messages`;
  }

  protected async getHeaders(params: ChatCompletionParameters): Promise<Record<string, string>> {
    const apiKey = await this.getApiKey(params, params.context?.user?.id);

    return {
      Authorization: `Bearer ${apiKey}`,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    };
  }

  async mapParameters(
    params: ChatCompletionParameters,
    storageService?: ProviderStorage | null,
    assetsUrl?: string,
  ): Promise<Record<string, any>> {
    const providerParams = storageService
      ? await resolvePrivateAssetUrls({ params, storageService, assetsUrl })
      : params;
    const modelConfig = await this.runtime.host.models.getModelConfigByMatchingModel(
      providerParams.model || "",
      providerParams.env,
      providerParams.provider || this.name,
    );

    if (!modelConfig) {
      throw new AssistantError(
        `Model configuration not found for ${providerParams.model}`,
        ErrorType.CONFIGURATION_ERROR,
      );
    }

    const commonParams = createCommonParameters(providerParams, modelConfig, "anthropic");
    const streamingParams = shouldEnableStreaming(
      modelConfig,
      this.supportsStreaming,
      providerParams.stream,
    )
      ? { stream: true }
      : {};
    const { tools } = getToolsForProvider(providerParams, modelConfig, "anthropic");
    const toolChoice =
      tools && modelConfig.supportsToolChoice !== false
        ? buildAnthropicToolChoice(
            providerParams.tool_choice,
            providerParams.parallel_tool_calls,
            modelConfig,
          )
        : undefined;
    const thinkingParams = shouldEnableProviderThinking(
      modelConfig,
      providerParams.reasoning_effort,
    )
      ? {
          thinking: {
            type: "enabled",
            budget_tokens: calculateReasoningBudget(providerParams, modelConfig),
          },
          top_p: undefined,
          temperature: 1,
          max_tokens: Math.max(commonParams.max_tokens, 1025),
        }
      : {};

    const payload = omitUndefinedValues({
      ...commonParams,
      ...streamingParams,
      tools,
      tool_choice: toolChoice,
      ...thinkingParams,
      system: providerParams.system_prompt,
      stop_sequences: providerParams.stop,
    });

    return limitAnthropicCacheControlBlocks(payload);
  }
}

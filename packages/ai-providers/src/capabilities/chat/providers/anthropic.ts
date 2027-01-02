import {
  resolveAdaptiveThinkingEffort,
  shouldEnableProviderThinking,
  usesAdaptiveThinkingApi,
} from "@ngriffin_uk/polychat-ai-models";
import type { ModelConfigItem } from "@ngriffin_uk/polychat-schemas";
import { omitKeys } from "@ngriffin_uk/polychat-utility-server/objects";
import { mergeToolDefinitionsByName } from "@ngriffin_uk/polychat-utility-server/tool-names";

import { fetchProviderJson } from "../../../fetch.js";
import type { ProviderStorage } from "../../../host.js";
import {
  calculateReasoningBudget,
  createCommonParameters,
  getToolsForProvider,
  shouldEnableStreaming,
} from "../../../parameters.js";
import type { ChatCompletionParameters } from "../../../types/index.js";
import { limitAnthropicCacheControlBlocks } from "../../../utils/anthropicCacheControl.js";
import {
  buildAnthropicHostedTools,
  buildAnthropicToolChoice,
} from "../../../utils/anthropicTools.js";
import { resolvePrivateAssetUrls } from "../../../utils/privateAssets.js";
import { anthropicAdapter } from "../adapters/anthropic.js";
import { BaseProvider } from "./base.js";

const ANTHROPIC_SAMPLING_PARAMETERS = ["temperature", "top_p", "top_k"] as const;
const ANTHROPIC_MINIMUM_THINKING_MAX_TOKENS = 1025;

interface AnthropicThinkingParameters {
  params: Record<string, unknown>;
  omitSamplingParameters: boolean;
}

function buildAnthropicThinkingParameters(
  params: ChatCompletionParameters,
  modelConfig: ModelConfigItem,
  effectiveMaxTokens: number,
): AnthropicThinkingParameters {
  if (!shouldEnableProviderThinking(modelConfig, params.reasoning_effort)) {
    return { params: {}, omitSamplingParameters: false };
  }

  if (usesAdaptiveThinkingApi(modelConfig)) {
    const effort = resolveAdaptiveThinkingEffort(modelConfig, params.reasoning_effort);

    return {
      params: {
        thinking: { type: "adaptive" },
        ...(effort ? { output_config: { effort } } : {}),
        max_tokens: effectiveMaxTokens,
      },
      omitSamplingParameters: true,
    };
  }

  return {
    params: {
      thinking: {
        type: "enabled",
        budget_tokens: calculateReasoningBudget(params, modelConfig),
      },
      top_p: undefined,
      temperature: 1,
      max_tokens: Math.max(effectiveMaxTokens, ANTHROPIC_MINIMUM_THINKING_MAX_TOKENS),
    },
    omitSamplingParameters: false,
  };
}

export class AnthropicProvider extends BaseProvider {
  name = "anthropic";
  supportsStreaming = true;
  isOpenAiCompatible = false;
  protected directBaseUrl = "https://api.anthropic.com";
  adapter = anthropicAdapter;

  protected getProviderKeyName(): string {
    return "ANTHROPIC_API_KEY";
  }

  protected async getEndpoint(): Promise<string> {
    return "v1/messages";
  }

  protected getAuthHeaders(apiKey: string): Record<string, string> {
    return { "x-api-key": apiKey, "anthropic-version": "2023-06-01" };
  }

  async mapParameters(
    params: ChatCompletionParameters,
    storageService?: ProviderStorage | null,
    assetsUrl?: string,
  ): Promise<Record<string, any>> {
    const providerParams = storageService
      ? await resolvePrivateAssetUrls({ params, storageService, assetsUrl })
      : params;
    const modelConfig = await this.requireModelConfig(providerParams);

    const commonParams = createCommonParameters(
      providerParams,
      modelConfig,
      this.name,
      this.isOpenAiCompatible,
    );

    const streamingParams = shouldEnableStreaming(
      modelConfig,
      this.supportsStreaming,
      providerParams.stream,
    )
      ? { stream: true }
      : {};

    const toolsParams = getToolsForProvider(providerParams, modelConfig, this.name);
    const tools = buildAnthropicHostedTools(providerParams, modelConfig);
    const allTools = mergeToolDefinitionsByName(tools, toolsParams.tools || []);

    const lastTool = allTools.at(-1);

    if (lastTool) {
      lastTool.cache_control = { type: "ephemeral" };
    }

    const anthropicSpecificTools =
      modelConfig?.supportsToolCalls && allTools.length > 0 ? { tools: allTools } : {};

    const toolChoice =
      allTools.length > 0 && modelConfig?.supportsToolChoice !== false
        ? buildAnthropicToolChoice(
            providerParams.tool_choice,
            providerParams.parallel_tool_calls,
            modelConfig,
          )
        : undefined;

    const thinking = buildAnthropicThinkingParameters(
      providerParams,
      modelConfig,
      commonParams.max_tokens,
    );

    const systemPromptParams = providerParams.system_prompt
      ? {
          system: [
            {
              type: "text" as const,
              text: providerParams.system_prompt,
              cache_control: { type: "ephemeral" },
            },
          ],
        }
      : {};

    const payload: Record<string, any> = {
      ...commonParams,
      ...streamingParams,
      ...anthropicSpecificTools,
      ...(toolChoice ? { tool_choice: toolChoice } : {}),
      ...thinking.params,
      ...systemPromptParams,
      stop_sequences: providerParams.stop,
    };

    return limitAnthropicCacheControlBlocks(
      thinking.omitSamplingParameters ? omitKeys(payload, ANTHROPIC_SAMPLING_PARAMETERS) : payload,
    );
  }

  async countTokens(
    params: ChatCompletionParameters,
    userId?: number,
  ): Promise<{ inputTokens: number }> {
    await this.validateParams(params);

    const modelConfig = await this.requireModelConfig(params);

    const body = {
      model: modelConfig.matchingModel,
      system: params.system_prompt,
      messages: params.messages,
    };

    return this.track(params, userId, async () => {
      const apiKey = await this.getApiKey(params, userId);
      const headers = {
        ...this.getAuthHeaders(apiKey),
        "Content-Type": "application/json",
      };
      const target = await this.resolveRequestTarget(params, "v1/messages/count_tokens", headers);

      const data = await fetchProviderJson<{ input_tokens: number }>(this.name, target.url, {
        headers: target.headers,
        body,
      });

      return { inputTokens: data.input_tokens };
    });
  }
}

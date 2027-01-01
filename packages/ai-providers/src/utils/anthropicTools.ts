import type { ModelConfigItem } from "@ngriffin_uk/polychat-schemas";
import { readOptionBag, readRecordOption } from "@ngriffin_uk/polychat-utility-server/options";

import type { ChatCompletionParameters } from "../types/index.js";

export const ANTHROPIC_TOOL_TYPES = {
  codeExecution: "code_execution_20260120",
  webFetch: "web_fetch_20260209",
  webSearch: "web_search_20260209",
} as const;

export function buildAnthropicHostedTools(
  params: ChatCompletionParameters,
  modelConfig: ModelConfigItem,
): Record<string, any>[] {
  return new AnthropicHostedToolBuilder(params, modelConfig).build();
}

class AnthropicHostedToolBuilder {
  private readonly enabledTools: readonly string[];
  private readonly options: ReturnType<typeof readOptionBag>;
  private readonly tools: Record<string, any>[] = [];

  constructor(
    params: ChatCompletionParameters,
    private readonly modelConfig: ModelConfigItem,
  ) {
    this.enabledTools = params.enabled_tools || [];
    this.options = readOptionBag(params.options);
  }

  build(): Record<string, any>[] {
    if (!this.modelConfig.supportsToolCalls) {
      return [];
    }

    this.addWebSearch();
    this.addCodeExecution();
    this.addWebFetch();

    return this.tools;
  }

  private addWebSearch() {
    if (
      this.modelConfig.supportsSearchGrounding &&
      this.enabledTools.includes("search_grounding")
    ) {
      this.tools.push(
        this.buildTool(ANTHROPIC_TOOL_TYPES.webSearch, "web_search", { max_uses: 3 }),
      );
    }
  }

  private addCodeExecution() {
    if (this.modelConfig.supportsCodeExecution && this.enabledTools.includes("code_execution")) {
      this.tools.push(this.buildTool(ANTHROPIC_TOOL_TYPES.codeExecution, "code_execution", {}));
    }
  }

  private addWebFetch() {
    if (this.modelConfig.supportsWebFetch && this.enabledTools.includes("web_fetch")) {
      this.tools.push(
        this.buildTool(ANTHROPIC_TOOL_TYPES.webFetch, "web_fetch", {
          max_uses: 5,
          citations: { enabled: true },
        }),
      );
    }
  }

  private buildTool(
    type: (typeof ANTHROPIC_TOOL_TYPES)[keyof typeof ANTHROPIC_TOOL_TYPES],
    name: string,
    defaults: Record<string, any>,
  ): Record<string, any> {
    const { name: _name, type: _type, ...toolOptions } = readRecordOption(this.options, name);

    return {
      type,
      name,
      ...defaults,
      ...toolOptions,
    };
  }
}

type AnthropicToolChoice =
  | { type: "auto"; disable_parallel_tool_use?: boolean }
  | { type: "any"; disable_parallel_tool_use?: boolean }
  | { type: "tool"; name: string; disable_parallel_tool_use?: boolean }
  | { type: "none" };

function isClaude55OrLater(modelConfig: ModelConfigItem | undefined): boolean {
  if (!modelConfig) {
    return false;
  }

  const label = `${modelConfig.family ?? ""} ${modelConfig.matchingModel} ${modelConfig.name ?? ""}`;

  return /claude-(opus|sonnet|haiku|fable|mythos)-5\.[5-9]/i.test(label);
}

export function buildAnthropicToolChoice(
  toolChoice: ChatCompletionParameters["tool_choice"],
  parallelToolCalls: boolean | undefined,
  modelConfig?: ModelConfigItem,
): AnthropicToolChoice | undefined {
  const parallelUse = parallelToolCalls === false ? { disable_parallel_tool_use: true } : {};
  const restrictToolChoice = isClaude55OrLater(modelConfig);

  if (toolChoice === undefined) {
    return parallelToolCalls === false ? { type: "auto", ...parallelUse } : undefined;
  }

  if (toolChoice === "none") {
    return { type: "none" };
  }

  if (toolChoice === "auto") {
    return { type: "auto", ...parallelUse };
  }

  if (toolChoice === "required") {
    return restrictToolChoice ? { type: "auto", ...parallelUse } : { type: "any", ...parallelUse };
  }

  if (
    typeof toolChoice === "object" &&
    toolChoice.type === "function" &&
    toolChoice.function?.name
  ) {
    return restrictToolChoice
      ? { type: "auto", ...parallelUse }
      : { type: "tool", name: toolChoice.function.name, ...parallelUse };
  }

  return undefined;
}

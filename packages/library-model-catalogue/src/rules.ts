import type { ModelConfigItem, ModelModality } from "@ngriffin_uk/polychat-schemas";

export interface ModelRule {
  applies: (model: ModelConfigItem) => boolean;
  values: (model: ModelConfigItem) => Partial<ModelConfigItem>;
}

function modelLabel(model: ModelConfigItem): string {
  return `${model.family ?? ""} ${model.matchingModel} ${model.name ?? ""}`;
}

function outputRule(pattern: RegExp, output: ModelModality): ModelRule {
  return {
    applies: (model) =>
      model.modalities?.output?.includes("text") === true && pattern.test(modelLabel(model)),
    values: (model) => ({
      modalities: { input: model.modalities?.input ?? ["text"], output: [output] },
    }),
  };
}

function hasEffort(model: ModelConfigItem, efforts: readonly string[]): boolean {
  return (
    model.reasoningConfig?.supportedEffortLevels?.some((level) => efforts.includes(level)) ?? false
  );
}

function strengthRule(
  strength: ModelModality,
  applies: (model: ModelConfigItem) => boolean | undefined,
): ModelRule {
  return {
    applies: (model) => applies(model) === true,
    values: (model) => ({ strengths: [...new Set([...(model.strengths ?? []), strength])] }),
  };
}

const acceptsInput = (modality: ModelModality) => (model: ModelConfigItem) =>
  model.modalities?.input.includes(modality);

const isClaude = (model: ModelConfigItem) => /claude/i.test(modelLabel(model));
const isClaude5 = (model: ModelConfigItem) =>
  isClaude(model) && /claude-(opus|sonnet|haiku|fable|mythos)-5/i.test(modelLabel(model));
const isGpt6 = (model: ModelConfigItem) => /gpt-6/i.test(modelLabel(model));
const isGemini4 = (model: ModelConfigItem) =>
  /gemini-4|gemini-helium|gemini-carbon|gemini-neon|gemini-hydrogen/i.test(modelLabel(model));

export const MODEL_RULES: readonly ModelRule[] = [
  outputRule(/rerank/i, "reranking"),
  outputRule(/embed|\bbge-|\bvoyage-|clipstral/i, "embedding"),
  outputRule(/guard/i, "guardrails"),
  outputRule(/transcri|whisper/i, "transcription"),
  {
    applies: (model) => isClaude5(model),
    values: (model) => ({
      reasoningConfig: { ...model.reasoningConfig, thinkingApi: "adaptive" },
      supportsTemperature: false,
      supportsTopP: false,
    }),
  },
  {
    applies: (model) => isClaude(model) && !isClaude5(model) && hasEffort(model, ["xhigh", "max"]),
    values: (model) => ({
      reasoningConfig: { ...model.reasoningConfig, thinkingApi: "adaptive" },
    }),
  },
  {
    applies: (model) => isClaude(model) && !isClaude5(model) && hasEffort(model, ["thinking"]),
    values: (model) => ({
      reasoningConfig: { ...model.reasoningConfig, thinkingApi: "budget" },
    }),
  },
  {
    applies: (model) => isClaude(model) && hasEffort(model, ["xhigh"]),
    values: () => ({ supportsTemperature: false }),
  },
  {
    applies: (model) => isGpt6(model),
    values: () => ({
      requiresResponsesApi: true,
    }),
  },
  {
    applies: (model) => isGemini4(model),
    values: () => ({
      supportsPromptCaching: true,
      supportsPromptCacheOptions: false,
    }),
  },
  {
    applies: (model) => model.supportsTemperature === false,
    values: () => ({ supportsTopP: false }),
  },
  {
    applies: (model) => model.provider === "openrouter" && /\(free\)/i.test(model.name ?? ""),
    values: () => ({ isFree: true }),
  },
];

export const STRENGTH_RULES: readonly ModelRule[] = [
  strengthRule("transcription", (model) => /transcri|whisper/i.test(modelLabel(model))),
  strengthRule("ocr", (model) => /\bocr\b/i.test(modelLabel(model))),
  strengthRule("vision", acceptsInput("image")),
  strengthRule("document", (model) => model.supportsAttachments || acceptsInput("pdf")(model)),
  strengthRule("audio", acceptsInput("audio")),
  strengthRule("video", acceptsInput("video")),
  strengthRule("tool_use", (model) => model.supportsToolCalls),
  strengthRule("search", (model) => model.supportsSearchGrounding),
  strengthRule("research", (model) => model.supportsWebFetch),
  strengthRule("coding", (model) => model.supportsCodeExecution),
  strengthRule("agents", (model) => model.supportsMcp || model.supportsComputerUse),
];

export function applyModelRules(
  model: ModelConfigItem,
  rules: readonly ModelRule[],
): ModelConfigItem {
  return rules.reduce(
    (current, rule) => (rule.applies(current) ? { ...current, ...rule.values(current) } : current),
    model,
  );
}

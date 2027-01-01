import {
  modelModalities,
  REASONING_EFFORT_LEVELS,
  type ModelConfigItem,
  type ModelModality,
  type ReasoningEffort,
} from "@ngriffin_uk/polychat-schemas";
import { omitUndefinedProperties } from "@ngriffin_uk/polychat-utility-core";

import { inferModelFamily } from "./family.js";
import type { UpstreamModel } from "./upstream.js";

const MODALITIES: ReadonlySet<string> = new Set(modelModalities);
const EFFORTS: ReadonlySet<unknown> = new Set(REASONING_EFFORT_LEVELS);
const BEDROCK_MANTLE_API = /^https:\/\/bedrock-mantle\.\$\{AWS_REGION\}\.api\.aws\/[\w/]+$/;

const fullDate = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" });
const monthDate = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function formatDate(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return undefined;
  }

  return (/^\d{4}-\d{2}$/.test(value) ? monthDate : fullDate).format(date);
}

export function toCostPer1k(perMillion: number | null | undefined): number | undefined {
  return typeof perMillion === "number" ? Number((perMillion / 1000).toFixed(10)) : undefined;
}

function priceMultiplier(tier: number | undefined, base: number | undefined): number | undefined {
  return tier && base ? Number((tier / base).toFixed(4)) : undefined;
}

function readLongContextPricing(
  cost: UpstreamModel["cost"],
): ModelConfigItem["longContextPricing"] {
  const [tier] = (cost?.tiers ?? [])
    .filter(({ tier: { type } }) => type === "context")
    .sort((left, right) => left.tier.size - right.tier.size);
  const inputMultiplier = priceMultiplier(tier?.input, cost?.input);
  const outputMultiplier = priceMultiplier(tier?.output, cost?.output);

  if (!tier || !inputMultiplier || !outputMultiplier) {
    return undefined;
  }

  return {
    inputTokenThreshold: tier.tier.size,
    inputMultiplier,
    outputMultiplier,
    cachedInputMultiplier: priceMultiplier(tier.cache_read, cost?.cache_read),
    cacheWriteMultiplier: priceMultiplier(tier.cache_write, cost?.cache_write),
  };
}

function readCacheWritePrice(model: UpstreamModel): Partial<ModelConfigItem> {
  const price = toCostPer1k(model.cost?.cache_write);

  return /claude/i.test(model.id)
    ? { costPer1kCacheWrite5mTokens: price }
    : { costPer1kCacheWriteTokens: price };
}

function isModality(value: string): value is ModelModality {
  return MODALITIES.has(value);
}

function isReasoningEffort(value: unknown): value is ReasoningEffort {
  return EFFORTS.has(value);
}

function knownModalities(values: string[] | undefined): ModelModality[] {
  const known = (values ?? []).filter(isModality);

  return known.length > 0 ? known : ["text"];
}

function readReasoningConfig(model: UpstreamModel): ModelConfigItem["reasoningConfig"] {
  const efforts = (model.reasoning_options ?? [])
    .filter((option) => option.type === "effort")
    .flatMap((option) => option.values ?? [])
    .filter(isReasoningEffort);
  const supportedEffortLevels = [...new Set(efforts)];

  if (supportedEffortLevels.length > 0) {
    return {
      supportedEffortLevels,
      defaultEffort: supportedEffortLevels.includes("none") ? "none" : supportedEffortLevels[0],
    };
  }

  return model.reasoning
    ? { supportedEffortLevels: ["none", "thinking"], defaultEffort: "none" }
    : undefined;
}

export function isBedrockMantleModel(model: UpstreamModel): boolean {
  return BEDROCK_MANTLE_API.test(model.provider?.api ?? "");
}

export function adaptUpstreamModel(model: UpstreamModel, provider: string): ModelConfigItem {
  const details = omitUndefinedProperties<Partial<ModelConfigItem>>({
    name: model.name || model.id,
    description: model.description?.trim() || undefined,
    family: model.family || inferModelFamily(model.id, provider),
    status: model.status,
    openWeights: model.open_weights,
    knowledgeCutoffDate: formatDate(model.knowledge),
    releaseDate: formatDate(model.release_date),
    lastUpdated: formatDate(model.last_updated),
    modalities: {
      input: knownModalities(model.modalities?.input),
      output: knownModalities(model.modalities?.output),
    },
    supportsAttachments: model.attachment,
    supportsTemperature: model.temperature,
    supportsToolCalls: model.tool_call,
    supportsResponseFormat: model.structured_output,
    contextWindow: model.limit?.context,
    maxTokens: model.limit?.output,
    costPer1kInputTokens: toCostPer1k(model.cost?.input),
    costPer1kOutputTokens: toCostPer1k(model.cost?.output),
    costPer1kReasoningTokens: toCostPer1k(model.cost?.reasoning),
    costPer1kCachedInputTokens: toCostPer1k(model.cost?.cache_read),
    ...readCacheWritePrice(model),
    longContextPricing: readLongContextPricing(model.cost),
    reasoningConfig: readReasoningConfig(model),
    ...(isBedrockMantleModel(model)
      ? { apiBaseUrl: model.provider?.api, apiShape: model.provider?.shape }
      : {}),
  });

  return { ...details, matchingModel: model.id, provider };
}

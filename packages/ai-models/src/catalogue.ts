import {
  buildModelCatalogue,
  getBundledProviderModels,
} from "@ngriffin_uk/polychat-library-model-catalogue";
import {
  agentModelConfig,
  isLineupEligibleModel,
  type ModelConfig,
  type ModelConfigItem,
  type ModelModality,
} from "@ngriffin_uk/polychat-schemas";

import { isChatSurfaceModel } from "./chat-surface.js";
import { modelSupportsModality } from "./modalities.js";

export interface ModelQueryOptions {
  excludeModalities?: ModelModality[];
  chatSurfaceOnly?: boolean;
}

export type ModelCatalogueLoader = () => ModelConfig | Promise<ModelConfig>;

interface CatalogueSnapshot {
  models: ModelConfig;
  queries: Map<string, ModelConfig>;
}

const snapshots = new WeakMap<ModelConfig, CatalogueSnapshot>();
let bundledCatalogue: ModelConfig | null = null;

function loadBundledCatalogue(): ModelConfig {
  bundledCatalogue ??= buildModelCatalogue({});

  return bundledCatalogue;
}

let loadCatalogue: ModelCatalogueLoader = loadBundledCatalogue;

export function configureModelCatalogue(loader: ModelCatalogueLoader): void {
  loadCatalogue = loader;
}

export function getProviderModels(provider: string): ModelConfig {
  return getBundledProviderModels(provider);
}

async function readSnapshot(): Promise<CatalogueSnapshot> {
  const catalogue = await loadCatalogue();
  const cached = snapshots.get(catalogue);

  if (cached) {
    return cached;
  }

  const snapshot = { models: { ...catalogue, ...agentModelConfig }, queries: new Map() };

  snapshots.set(catalogue, snapshot);

  return snapshot;
}

async function queryModels(
  key: string,
  predicate: (model: ModelConfigItem) => boolean,
): Promise<ModelConfig> {
  const { models, queries } = await readSnapshot();
  const cached = queries.get(key);

  if (cached) {
    return cached;
  }

  const matches = Object.fromEntries(
    Object.entries(models).filter(([, model]) => predicate(model)),
  );

  queries.set(key, matches);

  return matches;
}

export async function getModelConfigById(modelId: string): Promise<ModelConfigItem | undefined> {
  const { models } = await readSnapshot();

  if (Object.hasOwn(models, modelId)) {
    return models[modelId];
  }

  const separator = modelId.indexOf("/");
  const unscoped = separator > 0 ? models[modelId.slice(separator + 1)] : undefined;

  return unscoped?.provider === modelId.slice(0, separator) ? unscoped : undefined;
}

export async function findModelConfigByMatchingModel(
  matchingModel: string,
  provider?: string,
): Promise<ModelConfigItem | null> {
  const { models } = await readSnapshot();

  return (
    Object.values(models).find(
      (model) =>
        model.matchingModel === matchingModel && (!provider || model.provider === provider),
    ) ?? null
  );
}

export function getModels(options: ModelQueryOptions = {}): Promise<ModelConfig> {
  const excluded = [...(options.excludeModalities ?? [])].sort((left, right) =>
    left.localeCompare(right),
  );

  return queryModels(
    `models:${options.chatSurfaceOnly ?? false}:${excluded.join()}`,
    (model) =>
      !model.beta &&
      !excluded.some((modality) => modelSupportsModality(model, modality)) &&
      (!options.chatSurfaceOnly || isChatSurfaceModel(model)),
  );
}

export async function getAvailableStrengths(): Promise<string[]> {
  const { models } = await readSnapshot();

  return [...new Set(Object.values(models).flatMap((model) => model.strengths ?? []))];
}

export function getFreeModels(): Promise<ModelConfig> {
  return queryModels("free", (model) => Boolean(model.isFree));
}

export function getFeaturedModels(): Promise<ModelConfig> {
  return queryModels(
    "featured",
    (model) => Boolean(model.isFeatured) && !model.deprecated && model.status !== "deprecated",
  );
}

export function getLineupModels(): Promise<ModelConfig> {
  return queryModels("lineup", isLineupEligibleModel);
}

export function getLineupFreeModels(): Promise<ModelConfig> {
  return queryModels(
    "lineup-free",
    (model) => isLineupEligibleModel(model) && Boolean(model.isFree),
  );
}

export function getModelsByCapability(capability: string): Promise<ModelConfig> {
  return queryModels(`capability:${capability}`, (model) =>
    Boolean(model.strengths?.some((strength) => strength === capability)),
  );
}

export function getModelsByModality(modality: ModelModality): Promise<ModelConfig> {
  return queryModels(`modality:${modality}`, (model) => modelSupportsModality(model, modality));
}

export function getModelsByOutputModality(modality: ModelModality): Promise<ModelConfig> {
  return queryModels(`output:${modality}`, (model) =>
    (model.modalities?.output ?? []).includes(modality),
  );
}

export function getModelIdsByOutput(
  config: ModelConfig,
  provider: string,
  modality: ModelModality,
): string[] {
  return Object.entries(config)
    .filter(
      ([, model]) =>
        model.provider === provider && (model.modalities?.output ?? []).includes(modality),
    )
    .map(([id]) => id);
}

export function normaliseModelIdentifier(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

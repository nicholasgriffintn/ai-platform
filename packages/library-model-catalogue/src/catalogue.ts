import type { ModelConfig, ModelConfigItem } from "@ngriffin_uk/polychat-schemas";

import { adaptUpstreamModel, isBedrockMantleModel } from "./adapter.js";
import { inferModelFamily, sharedModelKey } from "./family.js";
import { providerDefinitions } from "./providers/index.js";
import { applyModelRules, MODEL_RULES, STRENGTH_RULES } from "./rules.js";
import type { ProviderDefinition, ProviderDefinitions } from "./schema.js";
import { selectOfferedModels } from "./selection.js";
import { parseUpstreamCatalogue, type UpstreamCatalogue, type UpstreamModel } from "./upstream.js";

export type ModelEnricher = (model: ModelConfigItem) => Partial<ModelConfigItem>;

export type ModelIdOwners = Record<string, string>;

export interface BuildCatalogueOptions {
  definitions?: ProviderDefinitions;
  idOwners?: ModelIdOwners;
  enrich?: ModelEnricher;
}

type ModelValues = NonNullable<ProviderDefinition["overrides"]>[string];

function belongsToProvider(provider: string, definition: ProviderDefinition) {
  const include = definition.include ? new RegExp(definition.include) : null;
  const exclude = new Set(definition.exclude);
  const isMantle = provider === "bedrock-mantle";

  return (model: UpstreamModel) =>
    (include?.test(model.id) ?? true) &&
    !exclude.has(model.id) &&
    isBedrockMantleModel(model) === isMantle;
}

function applyOverrides(model: ModelConfigItem, overrides: ModelValues): ModelConfigItem {
  const reasoningConfig = { ...model.reasoningConfig, ...overrides.reasoningConfig };
  const { supportedEffortLevels: efforts, defaultEffort } = reasoningConfig;

  if (efforts && defaultEffort && !efforts.includes(defaultEffort)) {
    reasoningConfig.defaultEffort = model.reasoningConfig?.defaultEffort;
  }

  return {
    ...model,
    ...overrides,
    ...(model.reasoningConfig || overrides.reasoningConfig ? { reasoningConfig } : {}),
  };
}

function listProviderModels(
  provider: string,
  definition: ProviderDefinition,
  upstream: UpstreamCatalogue,
): ModelConfig {
  const overrides = definition.overrides ?? {};
  const localIds = new Map<string, string[]>();

  for (const [localId, values] of Object.entries(overrides)) {
    const upstreamId = values.matchingModel ?? localId;

    localIds.set(upstreamId, [...(localIds.get(upstreamId) ?? []), localId]);
  }

  const ownModels = Object.entries(definition.models ?? {});
  const ownIds = new Set(ownModels.flatMap(([id, model]) => [id, model.matchingModel]));
  const belongs = belongsToProvider(provider, definition);
  const offered = selectOfferedModels(
    (upstream[definition.upstream ?? provider] ?? []).filter(
      (model) => belongs(model) && !ownIds.has(model.id),
    ),
    new Set(localIds.keys()),
  );
  const rules = (definition.rules ?? []).map(({ match, values }) => ({
    pattern: new RegExp(match),
    values,
  }));
  const models: ModelConfig = {};

  for (const upstreamModel of offered) {
    const adapted = rules
      .filter(({ pattern }) => pattern.test(upstreamModel.id))
      .reduce(
        (model, { values }) => applyOverrides(model, values),
        applyModelRules(
          { ...definition.defaults, ...adaptUpstreamModel(upstreamModel, provider) },
          MODEL_RULES,
        ),
      );

    for (const localId of localIds.get(upstreamModel.id) ?? [upstreamModel.id]) {
      models[localId] = applyModelRules(
        applyOverrides(adapted, overrides[localId] ?? {}),
        STRENGTH_RULES,
      );
    }
  }

  for (const [id, model] of ownModels) {
    models[id] = { ...definition.defaults, ...model, provider };
  }

  return models;
}

function completeModel(
  id: string,
  model: ModelConfigItem,
  enrich: ModelEnricher | undefined,
): ModelConfigItem {
  const name = model.name ?? id;
  const family = model.family ?? inferModelFamily(model.matchingModel, model.provider);
  const complete = { ...model, name, family, catalogueModel: sharedModelKey(family, name) };

  return enrich ? { ...complete, ...enrich(complete) } : complete;
}

function assignPublicId(
  id: string,
  provider: string,
  catalogue: ModelConfig,
  idOwners: ModelIdOwners,
): string {
  const isAvailable = (candidate: string) =>
    !Object.hasOwn(catalogue, candidate) && (idOwners[candidate] ?? provider) === provider;
  const scopedId = `${provider}/${id}`;
  let publicId = isAvailable(id) ? id : scopedId;

  for (let suffix = 2; !isAvailable(publicId); suffix += 1) {
    publicId = `${scopedId}-${suffix}`;
  }

  return publicId;
}

export function readModelIdOwners(catalogue: ModelConfig): ModelIdOwners {
  return Object.fromEntries(Object.entries(catalogue).map(([id, model]) => [id, model.provider]));
}

export function buildModelCatalogue(
  upstream: UpstreamCatalogue,
  { definitions = providerDefinitions, enrich, idOwners = {} }: BuildCatalogueOptions = {},
): ModelConfig {
  const catalogue: ModelConfig = {};

  for (const [provider, definition] of Object.entries(definitions)) {
    for (const [id, model] of Object.entries(listProviderModels(provider, definition, upstream))) {
      catalogue[assignPublicId(id, provider, catalogue, idOwners)] = completeModel(
        id,
        model,
        enrich,
      );
    }
  }

  return catalogue;
}

export function parseModelsDevCatalogue(payload: unknown): UpstreamCatalogue {
  return parseUpstreamCatalogue(
    payload,
    Object.entries(providerDefinitions).map(([provider, { upstream }]) => upstream ?? provider),
  );
}

export function getBundledProviderModels(provider: string): ModelConfig {
  const definition = providerDefinitions[provider];

  return definition ? listProviderModels(provider, definition, {}) : {};
}

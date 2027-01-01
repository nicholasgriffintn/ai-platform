import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import {
  buildModelCatalogue,
  countUpstreamModels,
  MODELS_DEV_API_URL,
  parseModelsDevCatalogue,
  providerDefinitions,
  readModelIdOwners,
  type ModelIdOwners,
} from "@ngriffin_uk/polychat-library-model-catalogue";
import type { ModelConfig } from "@ngriffin_uk/polychat-schemas";
import { DAY_MS, sha256Hex } from "@ngriffin_uk/polychat-utility-core";

import { createArtificialAnalysisEnricher } from "~/modules/model-analysis/application/artificial-analysis/enrichment";
import { ArtificialAnalysisRepository } from "~/modules/model-analysis/infrastructure/ArtificialAnalysisRepository";
import type { IEnv } from "~/types";

const logger = getLogger({ prefix: "modules/models/catalogue" });

const CATALOGUE_KEY = "model-catalogue";
const VERSION_KEY = "model-catalogue:version";
const VERSION_CHECK_MS = 5 * 60 * 1000;
const RETRY_MS = 60 * 1000;
const FETCH_TIMEOUT_MS = 20_000;
const MINIMUM_UPSTREAM_SHARE = 0.5;

interface StoredCatalogue {
  version: string;
  revision: string;
  etag: string | null;
  builtAt: number;
  upstreamModels: number;
  idOwners: ModelIdOwners;
  models: ModelConfig;
}

interface LoadedCatalogue {
  version: string | null;
  models: ModelConfig;
  checkAfter: number;
}

type RunInBackground = (work: Promise<unknown>) => void;

let loaded: LoadedCatalogue | null = null;
let loading: Promise<LoadedCatalogue> | null = null;
let revision: string | null = null;

async function definitionsRevision(): Promise<string> {
  revision ??= await sha256Hex(JSON.stringify(providerDefinitions));

  return revision;
}

function readStored(env: IEnv): Promise<StoredCatalogue | null> {
  return env.CACHE.get<StoredCatalogue>(CATALOGUE_KEY, "json");
}

function remember({ version, models }: StoredCatalogue): LoadedCatalogue {
  loaded = { version, models, checkAfter: Date.now() + VERSION_CHECK_MS };

  return loaded;
}

async function isCurrent(stored: StoredCatalogue): Promise<boolean> {
  return stored.revision === (await definitionsRevision()) && Date.now() - stored.builtAt < DAY_MS;
}

async function buildCatalogue(
  env: IEnv,
  previous: StoredCatalogue | null,
  response: Response,
): Promise<StoredCatalogue> {
  const upstream = parseModelsDevCatalogue(await response.json());
  const upstreamModels = countUpstreamModels(upstream);
  const previousModels = previous?.upstreamModels ?? 0;

  if (upstreamModels <= previousModels * MINIMUM_UPSTREAM_SHARE) {
    throw new Error(`models.dev listed ${upstreamModels} models, down from ${previousModels}`);
  }

  const models = buildModelCatalogue(upstream, {
    idOwners: previous?.idOwners,
    enrich: createArtificialAnalysisEnricher(await new ArtificialAnalysisRepository(env).listAll()),
  });

  return {
    version: await sha256Hex(JSON.stringify(models)),
    revision: await definitionsRevision(),
    etag: response.headers.get("etag"),
    builtAt: Date.now(),
    upstreamModels,
    idOwners: { ...previous?.idOwners, ...readModelIdOwners(models) },
    models,
  };
}

async function refreshStored(
  env: IEnv,
  previous: StoredCatalogue | null,
): Promise<StoredCatalogue> {
  const etag = previous && (await isCurrent(previous)) ? previous.etag : null;
  const response = await fetch(MODELS_DEV_API_URL, {
    headers: { Accept: "application/json", ...(etag ? { "If-None-Match": etag } : {}) },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (previous && response.status === 304) {
    return previous;
  }

  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`models.dev answered with ${response.status}`);
  }

  const next = await buildCatalogue(env, previous, response);

  await env.CACHE.put(CATALOGUE_KEY, JSON.stringify(next));
  await env.CACHE.put(VERSION_KEY, next.version);
  logger.info("Model catalogue refreshed", {
    models: Object.keys(next.models).length,
    changed: next.version !== previous?.version,
  });

  return next;
}

export async function refreshModelCatalogue(env: IEnv): Promise<void> {
  remember(await refreshStored(env, await readStored(env)));
}

async function loadLatest(env: IEnv, runInBackground: RunInBackground): Promise<LoadedCatalogue> {
  const stored = await readStored(env);

  if (!stored) {
    return remember(await refreshStored(env, null));
  }

  if (stored.revision !== (await definitionsRevision())) {
    runInBackground(
      refreshStored(env, stored)
        .then(remember)
        .catch((error: unknown) => logger.error("Model catalogue refresh failed", { error })),
    );
  }

  return remember(stored);
}

async function loadOrFallBack(
  env: IEnv,
  runInBackground: RunInBackground,
): Promise<LoadedCatalogue> {
  try {
    return await loadLatest(env, runInBackground);
  } catch (error) {
    logger.error("Model catalogue could not be loaded", { error, keepsPrevious: loaded !== null });
    loaded = {
      version: null,
      models: loaded?.models ?? buildModelCatalogue({}),
      checkAfter: Date.now() + RETRY_MS,
    };

    return loaded;
  } finally {
    loading = null;
  }
}

async function reloadWhenChanged(
  env: IEnv,
  version: string | null,
  runInBackground: RunInBackground,
): Promise<void> {
  if (version && (await env.CACHE.get(VERSION_KEY)) === version) {
    return;
  }

  await loadOrFallBack(env, runInBackground);
}

export async function loadModelCatalogue(
  env: IEnv,
  runInBackground: RunInBackground,
): Promise<ModelConfig> {
  if (!loaded) {
    if (loading === null) {
      loading = loadOrFallBack(env, runInBackground);
      runInBackground(loading);
    }

    return (await loading).models;
  }

  if (Date.now() >= loaded.checkAfter) {
    loaded.checkAfter = Date.now() + VERSION_CHECK_MS;
    runInBackground(
      reloadWhenChanged(env, loaded.version, runInBackground).catch((error: unknown) =>
        logger.warn("Model catalogue version check failed", { error }),
      ),
    );
  }

  return loaded.models;
}

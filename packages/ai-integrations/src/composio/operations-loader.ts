import type {
  ConfiguredComposioToolkit,
  ComposioToolkitOperation,
} from "@ngriffin_uk/polychat-library-composio";
import { getConfiguredComposioToolkit } from "@ngriffin_uk/polychat-library-composio";

export interface ComposioOperationsKV {
  get(key: string): Promise<string | null>;
}

export interface ComposioOperationsEnvironment {
  CACHE?: ComposioOperationsKV;
}

interface CachedOperations {
  operations: ComposioToolkitOperation[];
  toolCount: number;
  readToolCount: number;
  writeToolCount: number;
  loadedAt: number;
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const KV_KEY_PREFIX = "composio:toolkit:operations:";

const operationsCache = new Map<string, CachedOperations>();

interface StoredOperations {
  providerId: string;
  operations: ComposioToolkitOperation[];
  toolCount: number;
  readToolCount: number;
  writeToolCount: number;
  syncedAt: string;
}

function parseStoredOperations(value: string | null): StoredOperations | null {
  if (!value) {
    return null;
  }

  try {
    const parsed = JSON.parse(value) as StoredOperations;

    if (
      typeof parsed.providerId !== "string" ||
      !Array.isArray(parsed.operations) ||
      typeof parsed.toolCount !== "number"
    ) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

function bundledOperations(providerId: string): CachedOperations | null {
  const toolkit = getConfiguredComposioToolkit(providerId);

  if (!toolkit) {
    return null;
  }

  return {
    operations: toolkit.operations,
    toolCount: toolkit.toolCount,
    readToolCount: toolkit.readToolCount,
    writeToolCount: toolkit.writeToolCount,
    loadedAt: Date.now(),
  };
}

export async function loadToolkitOperations(
  env: ComposioOperationsEnvironment,
  providerId: string,
): Promise<CachedOperations | null> {
  const cached = operationsCache.get(providerId);

  if (cached && Date.now() - cached.loadedAt < CACHE_TTL_MS) {
    return cached;
  }

  const kv = env.CACHE;

  if (kv) {
    try {
      const stored = parseStoredOperations(await kv.get(`${KV_KEY_PREFIX}${providerId}`));

      if (stored) {
        const fresh: CachedOperations = {
          operations: stored.operations,
          toolCount: stored.toolCount,
          readToolCount: stored.readToolCount,
          writeToolCount: stored.writeToolCount,
          loadedAt: Date.now(),
        };

        operationsCache.set(providerId, fresh);

        return fresh;
      }
    } catch {}
  }

  const fallback = bundledOperations(providerId);

  if (fallback) {
    operationsCache.set(providerId, fallback);
  }

  return fallback;
}

export async function loadToolkitOperation(
  env: ComposioOperationsEnvironment,
  providerId: string,
  operationId: string,
): Promise<ComposioToolkitOperation | undefined> {
  const data = await loadToolkitOperations(env, providerId);

  return data?.operations.find((operation) => operation.id === operationId);
}

export function invalidateOperationsCache(providerId?: string): void {
  if (providerId) {
    operationsCache.delete(providerId);
  } else {
    operationsCache.clear();
  }
}

export function getCachedOperationsSync(
  providerId: string,
): ComposioToolkitOperation[] | undefined {
  const cached = operationsCache.get(providerId);

  if (cached && Date.now() - cached.loadedAt < CACHE_TTL_MS) {
    return cached.operations;
  }

  return undefined;
}

export async function warmOperationsCache(
  env: ComposioOperationsEnvironment,
  providerIds: string[],
): Promise<void> {
  await Promise.all(
    providerIds.map((providerId) => loadToolkitOperations(env, providerId).catch(() => undefined)),
  );
}

export function buildOperationsKVPayload(toolkit: ConfiguredComposioToolkit): StoredOperations {
  return {
    providerId: toolkit.providerId,
    operations: toolkit.operations,
    toolCount: toolkit.toolCount,
    readToolCount: toolkit.readToolCount,
    writeToolCount: toolkit.writeToolCount,
    syncedAt: new Date().toISOString(),
  };
}

export { KV_KEY_PREFIX };

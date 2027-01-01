import { and, eq } from "drizzle-orm";

import { createDatabaseClient } from "~/infrastructure/database/client";
import { conversation, project, resourceGrant } from "~/infrastructure/database/schema";
import { requiredColumn } from "~/infrastructure/database/sql";

import type { SyncEnv } from "./publish";

const AUDIENCE_CACHE_TTL_MS = 15_000;

interface CachedEntry<T> {
  value: T;
  expiresAt: number;
}

interface ConversationScope {
  userId: number | null;
  projectId: string | null;
}

const workspaceMembersCache = new Map<string, CachedEntry<number[]>>();
const projectWorkspaceCache = new Map<string, CachedEntry<string | null>>();
const conversationScopeCache = new Map<string, CachedEntry<ConversationScope | null>>();

function readCache<T>(cache: Map<string, CachedEntry<T>>, key: string): T | undefined {
  const cached = cache.get(key);

  if (!cached) {
    return undefined;
  }

  if (cached.expiresAt <= Date.now()) {
    cache.delete(key);

    return undefined;
  }

  return cached.value;
}

function writeCache<T>(cache: Map<string, CachedEntry<T>>, key: string, value: T): T {
  if (value === null || (Array.isArray(value) && value.length === 0)) {
    return value;
  }

  cache.set(key, { value, expiresAt: Date.now() + AUDIENCE_CACHE_TTL_MS });

  return value;
}

export function forgetWorkspaceAudience(workspaceId: string): void {
  workspaceMembersCache.delete(workspaceId);
}

export async function workspaceAudience(
  env: SyncEnv | undefined,
  workspaceId: string,
): Promise<number[]> {
  const database = env?.DB;

  if (!database) {
    return [];
  }

  const cached = readCache(workspaceMembersCache, workspaceId);

  if (cached) {
    return cached;
  }

  const members = await createDatabaseClient(database)
    .select({ userId: requiredColumn(resourceGrant.user_id) })
    .from(resourceGrant)
    .where(and(eq(resourceGrant.kind, "membership"), eq(resourceGrant.workspace_id, workspaceId)));

  return writeCache(
    workspaceMembersCache,
    workspaceId,
    members.map((member) => member.userId),
  );
}

export async function projectAudience(
  env: SyncEnv | undefined,
  projectId: string,
): Promise<number[]> {
  const database = env?.DB;

  if (!database) {
    return [];
  }

  let workspaceId = readCache(projectWorkspaceCache, projectId);

  if (workspaceId === undefined) {
    const record = await createDatabaseClient(database)
      .select({ workspaceId: project.workspace_id })
      .from(project)
      .where(eq(project.id, projectId))
      .get();

    workspaceId = writeCache(projectWorkspaceCache, projectId, record?.workspaceId ?? null);
  }

  return workspaceId ? workspaceAudience(env, workspaceId) : [];
}

export async function conversationAudience(
  env: SyncEnv | undefined,
  conversationId: string,
): Promise<number[]> {
  const database = env?.DB;

  if (!database) {
    return [];
  }

  let scope = readCache(conversationScopeCache, conversationId);

  if (scope === undefined) {
    const record = await createDatabaseClient(database)
      .select({ userId: conversation.user_id, projectId: conversation.project_id })
      .from(conversation)
      .where(eq(conversation.id, conversationId))
      .get();

    scope = writeCache(conversationScopeCache, conversationId, record ?? null);
  }

  if (!scope) {
    return [];
  }

  if (scope.projectId) {
    return projectAudience(env, scope.projectId);
  }

  return scope.userId ? [scope.userId] : [];
}

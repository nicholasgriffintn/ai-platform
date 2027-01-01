import { generatePrefixedId } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";
import {
  and,
  asc,
  eq,
  exists,
  getTableColumns,
  gt,
  inArray,
  isNotNull,
  lte,
  or,
  sql,
} from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { type ComposioConnectorSession, providerSession } from "~/infrastructure/database/schema";
import { isSame, requiredColumn } from "~/infrastructure/database/sql";

const composioConnectorSessionColumns = {
  ...getTableColumns(providerSession),
  remote_session_id: requiredColumn(providerSession.remote_session_id),
  kind: requiredColumn(providerSession.kind),
  toolkit_slug: requiredColumn(providerSession.toolkit_slug),
  allowed_operation_ids: requiredColumn(providerSession.allowed_operation_ids),
  run_id: requiredColumn(providerSession.run_id),
  state: requiredColumn(providerSession.state),
  expires_at: requiredColumn(providerSession.expires_at),
  cleanup_attempts: requiredColumn(providerSession.cleanup_attempts),
};

export interface ComposioConnectorSessionRecord {
  id: string;
  remoteSessionId: string;
  kind: "tool" | "connection";
  userId: number;
  provider: string;
  toolkitSlug: string;
  authConfigId: string | null;
  connectedAccountId: string | null;
  allowedOperationIds: readonly string[];
  runId: string;
  completionId: string | null;
  recipeId: string | null;
  installationId: string | null;
  projectId: string | null;
  teammateContextId: string | null;
  state: "active" | "claimed" | "cleanup_pending";
  createdAt: string;
  expiresAt: string;
  claimedAt: string | null;
  cleanupAttempts: number;
  cleanupAfter: string | null;
}

function parseAllowedOperationIds(
  value: ComposioConnectorSession["allowed_operation_ids"],
): string[] {
  const parsed = typeof value === "string" ? safeParseJson<unknown>(value) : value;

  return Array.isArray(parsed)
    ? parsed.filter((item): item is string => typeof item === "string")
    : [];
}

function parseSession(record: ComposioConnectorSession): ComposioConnectorSessionRecord {
  return {
    id: record.id,
    remoteSessionId: record.remote_session_id,
    kind: record.kind,
    userId: record.user_id,
    provider: record.provider,
    toolkitSlug: record.toolkit_slug,
    authConfigId: record.auth_config_id,
    connectedAccountId: record.connected_account_id,
    allowedOperationIds: parseAllowedOperationIds(record.allowed_operation_ids),
    runId: record.run_id,
    completionId: record.completion_id,
    recipeId: record.recipe_id,
    installationId: record.installation_id,
    projectId: record.project_id,
    teammateContextId: record.teammate_context_id,
    state: record.state,
    createdAt: record.created_at,
    expiresAt: record.expires_at,
    claimedAt: record.claimed_at,
    cleanupAttempts: record.cleanup_attempts,
    cleanupAfter: record.cleanup_after,
  };
}

export class ComposioConnectorSessionRepository extends BaseRepository {
  async create(input: {
    remoteSessionId: string;
    kind: "tool" | "connection";
    userId: number;
    provider: string;
    toolkitSlug: string;
    authConfigId?: string | null;
    connectedAccountId?: string | null;
    allowedOperationIds: readonly string[];
    runId: string;
    completionId?: string | null;
    recipeId?: string | null;
    installationId?: string | null;
    projectId?: string | null;
    teammateContextId?: string | null;
    createdAt?: string;
    expiresAt: string;
  }): Promise<ComposioConnectorSessionRecord> {
    const result = await this.database
      .insert(providerSession)
      .values({
        session_type: "connector",
        id: generatePrefixedId("ccs_"),
        remote_session_id: input.remoteSessionId,
        kind: input.kind,
        user_id: input.userId,
        provider: input.provider,
        toolkit_slug: input.toolkitSlug,
        auth_config_id: input.authConfigId ?? null,
        connected_account_id: input.connectedAccountId ?? null,
        allowed_operation_ids: input.allowedOperationIds,
        run_id: input.runId,
        completion_id: input.completionId ?? null,
        recipe_id: input.recipeId ?? null,
        installation_id: input.installationId ?? null,
        project_id: input.projectId ?? null,
        teammate_context_id: input.teammateContextId ?? null,
        state: "active",
        created_at: input.createdAt ?? new Date().toISOString(),
        expires_at: input.expiresAt,
        cleanup_attempts: 0,
      })
      .returning(composioConnectorSessionColumns)
      .get();

    if (!result) {
      throw new AssistantError("Failed to create Composio session", ErrorType.DATABASE_ERROR);
    }

    return parseSession(result);
  }

  async claimForExecution(input: {
    id: string;
    userId: number;
    provider: string;
    operationId: string;
    runId: string;
    completionId: string;
    recipeId?: string | null;
    installationId?: string | null;
    projectId?: string | null;
    teammateContextId?: string | null;
    claimedAt: string;
  }): Promise<ComposioConnectorSessionRecord | null> {
    const result = await this.database
      .update(providerSession)
      .set({
        state: "claimed",
        claimed_at: sql`COALESCE(${providerSession.claimed_at}, ${input.claimedAt})`,
      })
      .where(
        and(
          eq(providerSession.session_type, "connector"),
          eq(providerSession.id, input.id),
          eq(providerSession.user_id, input.userId),
          eq(providerSession.provider, input.provider),
          eq(providerSession.kind, "tool"),
          inArray(providerSession.state, ["active", "claimed"]),
          gt(providerSession.expires_at, input.claimedAt),
          eq(providerSession.run_id, input.runId),
          eq(providerSession.completion_id, input.completionId),
          isSame(providerSession.recipe_id, input.recipeId ?? null),
          isSame(providerSession.installation_id, input.installationId ?? null),
          isSame(providerSession.project_id, input.projectId ?? null),
          isSame(providerSession.teammate_context_id, input.teammateContextId ?? null),
          exists(
            sql`(SELECT 1 FROM json_each(${providerSession.allowed_operation_ids}) WHERE value = ${input.operationId})`,
          ),
        ),
      )
      .returning(composioConnectorSessionColumns)
      .get();

    return result ? parseSession(result) : null;
  }

  async markCleanupPending(input: { id: string; cleanupAfter: string }): Promise<void> {
    await this.database
      .update(providerSession)
      .set({
        state: "cleanup_pending",
        cleanup_attempts: sql`${providerSession.cleanup_attempts} + 1`,
        cleanup_after: input.cleanupAfter,
      })
      .where(and(eq(providerSession.session_type, "connector"), eq(providerSession.id, input.id)));
  }

  async markRunCleanupPending(input: { runId: string; cleanupAfter: string }): Promise<void> {
    await this.database
      .update(providerSession)
      .set({
        state: "cleanup_pending",
        cleanup_attempts: sql`${providerSession.cleanup_attempts} + 1`,
        cleanup_after: input.cleanupAfter,
      })
      .where(
        and(
          eq(providerSession.session_type, "connector"),
          eq(providerSession.run_id, input.runId),
          inArray(providerSession.state, ["active", "claimed"]),
        ),
      );
  }

  async markContextsCleanupPending(contextIds: string[], cleanupAfter: string): Promise<void> {
    const ids = [...new Set(contextIds)];

    if (ids.length === 0) {
      return;
    }

    await this.database
      .update(providerSession)
      .set({
        state: "cleanup_pending",
        cleanup_attempts: sql`${providerSession.cleanup_attempts} + 1`,
        cleanup_after: cleanupAfter,
      })
      .where(
        and(
          eq(providerSession.session_type, "connector"),
          inArray(providerSession.teammate_context_id, ids),
          inArray(providerSession.state, ["active", "claimed"]),
        ),
      );
  }

  async claimCleanup(input: {
    id: string;
    now: string;
    leaseUntil: string;
  }): Promise<ComposioConnectorSessionRecord | null> {
    const result = await this.database
      .update(providerSession)
      .set({ state: "cleanup_pending", cleanup_after: input.leaseUntil })
      .where(
        and(
          eq(providerSession.session_type, "connector"),
          eq(providerSession.id, input.id),
          or(
            lte(providerSession.expires_at, input.now),
            and(
              eq(providerSession.state, "cleanup_pending"),
              lte(providerSession.cleanup_after, input.now),
            ),
          ),
        ),
      )
      .returning(composioConnectorSessionColumns)
      .get();

    return result ? parseSession(result) : null;
  }

  async delete(id: string): Promise<void> {
    await this.database
      .delete(providerSession)
      .where(and(eq(providerSession.session_type, "connector"), eq(providerSession.id, id)));
  }

  async getById(id: string): Promise<ComposioConnectorSessionRecord | null> {
    const result = await this.database
      .select(composioConnectorSessionColumns)
      .from(providerSession)
      .where(and(eq(providerSession.session_type, "connector"), eq(providerSession.id, id)))
      .get();

    return result ? parseSession(result) : null;
  }

  async listCleanupDue(input: {
    now: string;
    limit: number;
  }): Promise<ComposioConnectorSessionRecord[]> {
    const limit = Math.max(1, Math.min(100, Math.floor(input.limit)));
    const results = await this.database
      .select(composioConnectorSessionColumns)
      .from(providerSession)
      .where(
        and(
          eq(providerSession.session_type, "connector"),
          or(
            lte(providerSession.expires_at, input.now),
            and(
              eq(providerSession.state, "cleanup_pending"),
              isNotNull(providerSession.cleanup_after),
              lte(providerSession.cleanup_after, input.now),
            ),
          ),
        ),
      )
      .orderBy(
        asc(
          sql`CASE WHEN ${providerSession.state} = 'cleanup_pending'
            THEN COALESCE(${providerSession.cleanup_after}, ${providerSession.expires_at})
            ELSE ${providerSession.expires_at} END`,
        ),
      )
      .limit(limit);

    return results.map(parseSession);
  }
}

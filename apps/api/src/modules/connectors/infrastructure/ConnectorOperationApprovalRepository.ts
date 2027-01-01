import { generatePrefixedId } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { parseJsonRecord } from "@ngriffin_uk/polychat-utility-server/json";
import {
  and,
  desc,
  eq,
  exists,
  getTableColumns,
  gt,
  inArray,
  isNull,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import {
  type ConnectorOperationApproval,
  approval,
  conversationRun,
} from "~/infrastructure/database/schema";
import { isSame, requiredColumn, typedColumn } from "~/infrastructure/database/sql";

const connectorOperationApprovalColumns = {
  ...getTableColumns(approval),
  expires_at: requiredColumn(approval.expires_at),
  user_id: requiredColumn(approval.user_id),
  run_id: requiredColumn(approval.run_id),
  run_attempt: requiredColumn(approval.run_attempt),
  completion_id: requiredColumn(approval.completion_id),
  provider: requiredColumn(approval.provider),
  operation: requiredColumn(approval.operation),
  connected_account_id: requiredColumn(approval.connected_account_id),
  channel: requiredColumn(approval.channel),
  argument_digest: requiredColumn(approval.argument_digest),
  arguments_json: requiredColumn(approval.arguments_json),
  authority_revision: requiredColumn(approval.authority_revision),
  state: typedColumn<ConnectorOperationApproval["state"]>(approval.state),
};

export interface ConnectorOperationApprovalRecord {
  id: string;
  userId: number;
  runId: string;
  runAttempt: number;
  completionId: string;
  provider: string;
  operation: string;
  connectedAccountId: string;
  channel: string;
  argumentDigest: string;
  arguments: Record<string, unknown>;
  authorityRevision: number;
  recipeId?: string;
  installationId?: string;
  projectId?: string;
  teammateContextId?: string;
  state: "pending" | "approved" | "rejected" | "consumed";
  createdAt: string;
  expiresAt: string;
  resolvedAt: string | null;
  consumedAt: string | null;
  executionState: "running" | "completed" | "indeterminate" | null;
  executionToken: string | null;
  executionLeaseExpiresAt: string | null;
  executionResult: Record<string, unknown> | null;
}

function parseApproval(record: ConnectorOperationApproval): ConnectorOperationApprovalRecord {
  return {
    id: record.id,
    userId: record.user_id,
    runId: record.run_id,
    runAttempt: record.run_attempt,
    completionId: record.completion_id,
    provider: record.provider,
    operation: record.operation,
    connectedAccountId: record.connected_account_id,
    channel: record.channel,
    argumentDigest: record.argument_digest,
    arguments: parseJsonRecord(record.arguments_json),
    authorityRevision: record.authority_revision,
    ...(record.recipe_id ? { recipeId: record.recipe_id } : {}),
    ...(record.installation_id ? { installationId: record.installation_id } : {}),
    ...(record.project_id ? { projectId: record.project_id } : {}),
    ...(record.teammate_context_id ? { teammateContextId: record.teammate_context_id } : {}),
    state: record.state,
    createdAt: record.created_at,
    expiresAt: record.expires_at,
    resolvedAt: record.resolved_at,
    consumedAt: record.consumed_at,
    executionState: record.execution_state,
    executionToken: record.execution_token,
    executionLeaseExpiresAt: record.execution_lease_expires_at,
    executionResult: record.execution_result_json
      ? parseJsonRecord(record.execution_result_json)
      : null,
  };
}

export class ConnectorOperationApprovalRepository extends BaseRepository {
  async listConsumedRunIds(runIds: readonly string[]): Promise<Set<string>> {
    const uniqueRunIds = [...new Set(runIds)];

    if (uniqueRunIds.length === 0) {
      return new Set();
    }

    const rows = await this.database
      .selectDistinct({ run_id: requiredColumn(approval.run_id) })
      .from(approval)
      .where(
        and(
          eq(approval.kind, "connector"),
          eq(approval.state, "consumed"),
          inArray(approval.run_id, uniqueRunIds),
        ),
      );

    return new Set(rows.map((row) => row.run_id));
  }

  async getByIdsForUser(
    ids: readonly string[],
    userId: number,
  ): Promise<ConnectorOperationApprovalRecord[]> {
    const uniqueIds = [...new Set(ids)];

    if (uniqueIds.length === 0) {
      return [];
    }

    const results = await this.database
      .select(connectorOperationApprovalColumns)
      .from(approval)
      .where(
        and(
          eq(approval.kind, "connector"),
          eq(approval.user_id, userId),
          inArray(approval.id, uniqueIds),
        ),
      );

    return results.map(parseApproval);
  }

  async listPendingForUser(
    userId: number,
    now: string,
    limit: number,
  ): Promise<ConnectorOperationApprovalRecord[]> {
    const results = await this.database
      .select(connectorOperationApprovalColumns)
      .from(approval)
      .where(
        and(
          eq(approval.kind, "connector"),
          eq(approval.user_id, userId),
          eq(approval.state, "pending"),
          gt(approval.expires_at, now),
        ),
      )
      .orderBy(desc(approval.created_at), desc(approval.id))
      .limit(limit);

    return results.map(parseApproval);
  }

  async getByIdForUser(
    id: string,
    userId: number,
  ): Promise<ConnectorOperationApprovalRecord | null> {
    const result = await this.database
      .select(connectorOperationApprovalColumns)
      .from(approval)
      .where(and(eq(approval.kind, "connector"), eq(approval.id, id), eq(approval.user_id, userId)))
      .get();

    return result ? parseApproval(result) : null;
  }

  async getResumableByIdForUser(
    id: string,
    userId: number,
  ): Promise<ConnectorOperationApprovalRecord | null> {
    const result = await this.database
      .select(connectorOperationApprovalColumns)
      .from(approval)
      .innerJoin(
        conversationRun,
        and(
          eq(conversationRun.id, approval.run_id),
          eq(conversationRun.attempt, approval.run_attempt),
          eq(conversationRun.conversation_id, approval.completion_id),
          eq(conversationRun.initiator_user_id, approval.user_id),
        ),
      )
      .where(
        and(
          eq(approval.kind, "connector"),
          eq(approval.id, id),
          eq(approval.user_id, userId),
          eq(conversationRun.status, "awaiting_approval"),
          eq(conversationRun.interaction_kind, "approval"),
        ),
      )
      .get();

    return result ? parseApproval(result) : null;
  }

  async create(input: {
    userId: number;
    runId: string;
    runAttempt: number;
    completionId: string;
    provider: string;
    operation: string;
    connectedAccountId: string;
    channel: string;
    argumentDigest: string;
    arguments: Record<string, unknown>;
    authorityRevision: number;
    recipeId?: string;
    installationId?: string;
    projectId?: string;
    teammateContextId?: string;
    createdAt?: string;
    expiresAt: string;
  }): Promise<ConnectorOperationApprovalRecord> {
    const result = await this.database
      .insert(approval)
      .values({
        kind: "connector",
        id: generatePrefixedId("coa_"),
        user_id: input.userId,
        run_id: input.runId,
        run_attempt: input.runAttempt,
        completion_id: input.completionId,
        provider: input.provider,
        operation: input.operation,
        connected_account_id: input.connectedAccountId,
        channel: input.channel,
        argument_digest: input.argumentDigest,
        arguments_json: input.arguments,
        authority_revision: input.authorityRevision,
        recipe_id: input.recipeId ?? null,
        installation_id: input.installationId ?? null,
        project_id: input.projectId ?? null,
        teammate_context_id: input.teammateContextId ?? null,
        state: "pending",
        created_at: input.createdAt ?? new Date().toISOString(),
        expires_at: input.expiresAt,
      })
      .returning(connectorOperationApprovalColumns)
      .get();

    if (!result) {
      throw new AssistantError("Failed to create connector approval", ErrorType.DATABASE_ERROR);
    }

    return parseApproval(result);
  }

  async resolve(input: {
    id: string;
    userId: number;
    resolution: "approved" | "rejected";
    resolvedAt: string;
  }): Promise<ConnectorOperationApprovalRecord | null> {
    const result = await this.database
      .update(approval)
      .set({ state: input.resolution, resolved_at: input.resolvedAt })
      .where(
        and(
          eq(approval.kind, "connector"),
          eq(approval.id, input.id),
          eq(approval.user_id, input.userId),
          eq(approval.state, "pending"),
          gt(approval.expires_at, input.resolvedAt),
          exists(
            this.database
              .select({ found: sql`1` })
              .from(conversationRun)
              .where(
                and(
                  eq(conversationRun.id, approval.run_id),
                  eq(conversationRun.attempt, approval.run_attempt),
                  eq(conversationRun.conversation_id, approval.completion_id),
                  eq(conversationRun.initiator_user_id, approval.user_id),
                  eq(conversationRun.status, "awaiting_approval"),
                  eq(conversationRun.interaction_kind, "approval"),
                ),
              ),
          ),
        ),
      )
      .returning(connectorOperationApprovalColumns)
      .get();

    return result ? parseApproval(result) : null;
  }

  async consume(input: {
    id: string;
    userId: number;
    runId: string;
    completionId: string;
    provider: string;
    operation: string;
    connectedAccountId: string;
    channel: string;
    argumentDigest: string;
    authorityRevision: number;
    recipeId?: string;
    installationId?: string;
    projectId?: string;
    teammateContextId?: string;
    consumedAt: string;
    executionToken: string;
    executionLeaseExpiresAt: string;
  }): Promise<ConnectorOperationApprovalRecord | null> {
    const result = await this.database
      .update(approval)
      .set({
        state: "consumed",
        consumed_at: input.consumedAt,
        execution_state: "running",
        execution_token: input.executionToken,
        execution_lease_expires_at: input.executionLeaseExpiresAt,
        execution_result_json: null,
      })
      .where(
        and(
          eq(approval.kind, "connector"),
          eq(approval.id, input.id),
          eq(approval.user_id, input.userId),
          eq(approval.state, "approved"),
          gt(approval.expires_at, input.consumedAt),
          eq(approval.run_id, input.runId),
          eq(approval.completion_id, input.completionId),
          eq(approval.provider, input.provider),
          eq(approval.operation, input.operation),
          eq(approval.connected_account_id, input.connectedAccountId),
          eq(approval.channel, input.channel),
          eq(approval.argument_digest, input.argumentDigest),
          eq(approval.authority_revision, input.authorityRevision),
          isSame(approval.recipe_id, input.recipeId ?? null),
          isSame(approval.installation_id, input.installationId ?? null),
          isSame(approval.project_id, input.projectId ?? null),
          isSame(approval.teammate_context_id, input.teammateContextId ?? null),
          exists(
            this.database
              .select({ found: sql`1` })
              .from(conversationRun)
              .where(
                and(
                  eq(conversationRun.id, approval.run_id),
                  eq(conversationRun.attempt, approval.run_attempt),
                  eq(conversationRun.conversation_id, approval.completion_id),
                  eq(conversationRun.initiator_user_id, approval.user_id),
                  eq(conversationRun.status, "awaiting_approval"),
                  eq(conversationRun.interaction_kind, "approval"),
                ),
              ),
          ),
        ),
      )
      .returning(connectorOperationApprovalColumns)
      .get();

    return result ? parseApproval(result) : null;
  }

  async recordExecutionResult(input: {
    id: string;
    userId: number;
    executionToken: string;
    result: Record<string, unknown>;
  }): Promise<ConnectorOperationApprovalRecord | null> {
    const result = await this.database
      .update(approval)
      .set({
        execution_state: "completed",
        execution_result_json: input.result,
        execution_lease_expires_at: null,
      })
      .where(
        and(
          eq(approval.kind, "connector"),
          eq(approval.id, input.id),
          eq(approval.user_id, input.userId),
          eq(approval.state, "consumed"),
          eq(approval.execution_state, "running"),
          eq(approval.execution_token, input.executionToken),
        ),
      )
      .returning(connectorOperationApprovalColumns)
      .get();

    return result ? parseApproval(result) : null;
  }

  async recordIndeterminateExecution(input: {
    id: string;
    userId: number;
    observedAt: string;
    result: Record<string, unknown>;
  }): Promise<ConnectorOperationApprovalRecord | null> {
    const result = await this.database
      .update(approval)
      .set({
        execution_state: "indeterminate",
        execution_result_json: input.result,
        execution_lease_expires_at: null,
      })
      .where(
        and(
          eq(approval.kind, "connector"),
          eq(approval.id, input.id),
          eq(approval.user_id, input.userId),
          eq(approval.state, "consumed"),
          isNull(approval.execution_result_json),
          or(
            isNull(approval.execution_state),
            eq(approval.execution_state, "indeterminate"),
            and(
              eq(approval.execution_state, "running"),
              lte(approval.execution_lease_expires_at, input.observedAt),
            ),
          ),
        ),
      )
      .returning(connectorOperationApprovalColumns)
      .get();

    return result ? parseApproval(result) : null;
  }

  async deleteUnconsumedForRun(runId: string, runAttempt: number): Promise<void> {
    await this.database
      .delete(approval)
      .where(
        and(
          eq(approval.kind, "connector"),
          eq(approval.run_id, runId),
          eq(approval.run_attempt, runAttempt),
          inArray(approval.state, ["pending", "approved"]),
        ),
      );
  }

  async deleteExpired(input: { pendingBefore: string; resolvedBefore: string }): Promise<number> {
    const result = await this.database
      .delete(approval)
      .where(
        and(
          eq(approval.kind, "connector"),
          or(
            and(eq(approval.state, "pending"), lte(approval.expires_at, input.pendingBefore)),
            and(ne(approval.state, "pending"), lte(approval.expires_at, input.resolvedBefore)),
          ),
        ),
      );

    return result.meta?.changes ?? 0;
  }
}

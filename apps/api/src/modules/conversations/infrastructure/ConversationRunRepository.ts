import { ownsResource } from "@ngriffin_uk/polychat-library-policy";
import {
  CHAT_RUN_PROTOCOL_VERSION,
  LIVE_DELEGATION_STATES,
  TEAMMATE_RUN_RECONCILIATION_TASK_TYPE,
  canTransitionChatRun,
  chatContextSnapshotSchema,
  chatRetrySnapshotSchema,
  isTerminalChatRunStatus,
  type ChatContextSnapshot,
  type ChatRetrySnapshot,
  type ChatRun,
  type ChatRunInteractionKind,
  type ChatRunCommandKind,
  type ChatRunCommandReceipt,
  type ChatRunEvent,
  type ChatRunTrigger,
  type ChatRunStatus,
  runProvenanceSchema,
  type RunProvenance,
  type DelegationState,
} from "@ngriffin_uk/polychat-schemas";
import { isRecord, generateId } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";
import {
  type SQL,
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  getTableColumns,
  gt,
  inArray,
  isNull,
  lt,
  or,
  sql,
  like,
} from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import {
  type ConversationRunEventRow,
  type ConversationRunRow,
  conversationRun,
  conversationRunCommand,
  conversationRunEvent,
  message,
  project,
  teammateContext,
  delegation,
} from "~/infrastructure/database/schema";
import { keepValue } from "~/infrastructure/database/sql";
import {
  prepareRetryRunEvent,
  prepareRunEvent,
  prepareRunEventTrim,
} from "~/modules/conversations/infrastructure/run-event-statements";
import type { IEnv } from "~/types";

const WAITING_STATUSES = ["awaiting_input", "awaiting_approval", "awaiting_takeover"] as const;
const ACTIVE_STATUSES = ["accepted", "running", ...WAITING_STATUSES] as const;
const UNSETTLED_STATUSES = [...ACTIVE_STATUSES, "cancelling"] as const;
const SETTLED_OR_WAITING_STATUSES = [
  ...WAITING_STATUSES,
  "succeeded",
  "failed",
  "cancelled",
  "interrupted",
] as const;

interface CommandReceiptRow extends ConversationRunRow {
  command_id: string;
  command_kind: ChatRunCommandKind;
  input_digest: string;
  accepted_at: string;
}

function safeParseRunConfiguration(value: string): Record<string, unknown> | null {
  const parsed = safeParseJson<unknown>(value);

  return isRecord(parsed) ? parsed : null;
}

export interface AcceptRunCommandParams {
  commandId: string;
  conversationId: string;
  digest: string;
  kind: ChatRunCommandKind;
  userId: number;
  projectId?: string | null;
  projectTaskId?: string | null;
  stageId?: string | null;
  runId?: string;
  interactionId?: string;
  trigger?: ChatRunTrigger;
  teammateContextId?: string | null;
  computerId?: string | null;
  recipeInstallationId?: string | null;
  delegationId?: string;
  resolvedConfiguration?: Record<string, unknown> | null;
  spendCapCreditMicros?: number | null;
}

export interface AcceptRunCancellationParams {
  commandId: string;
  digest: string;
  expectedAttempt: number;
  runId: string;
  userId: number;
}

function formatRun(row: ConversationRunRow): ChatRun {
  let context: ChatContextSnapshot | null = null;
  let retry: ChatRetrySnapshot | null = null;

  if (row.context_json) {
    try {
      const parsed = chatContextSnapshotSchema.safeParse(JSON.parse(row.context_json));

      context = parsed.success ? parsed.data : null;
    } catch {
      context = null;
    }
  }

  if (row.retry_json) {
    try {
      const parsed = chatRetrySnapshotSchema.safeParse(JSON.parse(row.retry_json));

      retry = parsed.success ? parsed.data : null;
    } catch {
      retry = null;
    }
  }

  let provenance = null;

  if (row.provenance_json) {
    try {
      const parsed = runProvenanceSchema.safeParse(JSON.parse(row.provenance_json));

      provenance = parsed.success ? parsed.data : null;
    } catch {
      provenance = null;
    }
  }

  return {
    protocolVersion: CHAT_RUN_PROTOCOL_VERSION,
    id: row.id,
    conversationId: row.conversation_id,
    projectId: row.project_id,
    projectTaskId: row.project_task_id,
    stageId: row.stage_id,
    initiatorUserId: row.initiator_user_id,
    status: row.status,
    interactionKind: row.interaction_kind,
    teammateContextId: row.teammate_context_id,
    computerId: row.computer_id,
    recipeInstallationId: row.recipe_installation_id ?? null,
    resolvedConfiguration: row.resolved_configuration_json
      ? safeParseRunConfiguration(row.resolved_configuration_json)
      : null,
    attempt: row.attempt,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    cancellationRequestedAt: row.cancellation_requested_at,
    terminalReason: row.terminal_reason,
    lastMessageId: row.last_message_id,
    trigger: row.trigger ?? "user",
    context,
    retry,
    spendCapCreditMicros: row.spend_cap_credit_micros,
    ...(provenance ? { provenance } : {}),
  };
}

function formatReceipt(row: CommandReceiptRow, duplicate: boolean): ChatRunCommandReceipt {
  return {
    protocolVersion: CHAT_RUN_PROTOCOL_VERSION,
    commandId: row.command_id,
    run: formatRun(row),
    kind: row.command_kind,
    acceptedAt: row.accepted_at,
    duplicate,
  };
}

function formatEvent(row: ConversationRunEventRow): ChatRunEvent {
  let data: Record<string, unknown> = {};

  try {
    const parsed = JSON.parse(row.data) as unknown;

    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      data = parsed as Record<string, unknown>;
    }
  } catch {
    data = {};
  }

  return {
    protocolVersion: row.protocol_version,
    id: row.id,
    runId: row.run_id,
    sequence: row.sequence,
    attempt: row.attempt,
    type: row.type,
    occurredAt: row.occurred_at,
    data,
  };
}

function assertCompatibleCommand(row: CommandReceiptRow, params: AcceptRunCommandParams): void {
  if (
    row.conversation_id !== params.conversationId ||
    row.command_kind !== params.kind ||
    row.input_digest !== params.digest ||
    (params.runId !== undefined && row.id !== params.runId)
  ) {
    throw new AssistantError(
      "This command id was already used with different input",
      ErrorType.CONFLICT_ERROR,
      409,
    );
  }
}

export class ConversationRunRepository extends BaseRepository<Pick<IEnv, "DB">> {
  async getById(runId: string): Promise<ChatRun | null> {
    const row = await this.database
      .select()
      .from(conversationRun)
      .where(eq(conversationRun.id, runId))
      .get();

    return row ? formatRun(row) : null;
  }

  async countInterruptedForConversation(conversationId: string): Promise<number> {
    const row = await this.database
      .select({ count: count() })
      .from(conversationRun)
      .where(
        and(
          eq(conversationRun.conversation_id, conversationId),
          eq(conversationRun.status, "interrupted"),
        ),
      )
      .get();

    return row?.count ?? 0;
  }

  async getLatestForConversation(conversationId: string): Promise<ChatRun | null> {
    const row = await this.database
      .select()
      .from(conversationRun)
      .where(eq(conversationRun.conversation_id, conversationId))
      .orderBy(desc(conversationRun.created_at), desc(conversationRun.id))
      .limit(1)
      .get();

    return row ? formatRun(row) : null;
  }

  async markUsageRefunded(runId: string): Promise<void> {
    await this.database
      .update(conversationRun)
      .set({ usage_refunded_at: new Date().toISOString() })
      .where(
        and(
          eq(conversationRun.id, runId),
          isNull(conversationRun.usage_refunded_at),
          inArray(conversationRun.status, ["failed", "interrupted"]),
        ),
      );
  }

  async updateContext(
    runId: string,
    attempt: number,
    context: ChatContextSnapshot,
  ): Promise<ChatRun | null> {
    const row = await this.database
      .update(conversationRun)
      .set({ context_json: JSON.stringify(context), updated_at: context.generatedAt })
      .where(
        and(
          eq(conversationRun.id, runId),
          eq(conversationRun.attempt, attempt),
          inArray(conversationRun.status, UNSETTLED_STATUSES),
        ),
      )
      .returning()
      .get();

    return row ? formatRun(row) : null;
  }

  async updateRetry(
    runId: string,
    attempt: number,
    retry: ChatRetrySnapshot | null,
  ): Promise<ChatRun | null> {
    const now = new Date().toISOString();
    const retryJson = retry ? JSON.stringify(retry) : null;
    const update = this.database
      .update(conversationRun)
      .set({
        retry_json: retryJson,
        updated_at: now,
        event_sequence: sql`${conversationRun.event_sequence} + 1`,
      })
      .where(
        and(
          eq(conversationRun.id, runId),
          eq(conversationRun.attempt, attempt),
          eq(conversationRun.status, "running"),
        ),
      )
      .returning();
    const event = {
      id: `event_${generateId()}`,
      runId,
      type: "response.retry_changed",
      occurredAt: now,
      data: { retry },
      expectedAttempt: attempt,
    };
    const [[row]] = await this.database.batch([
      update,
      prepareRetryRunEvent(this.database, event, retryJson),
      prepareRunEventTrim(this.database, runId),
    ]);

    return row ? formatRun(row) : null;
  }

  async checkpointPartialContent(
    runId: string,
    attempt: number,
    content: string,
  ): Promise<boolean> {
    const result = await this.database
      .update(conversationRun)
      .set({ partial_content: content })
      .where(
        and(
          eq(conversationRun.id, runId),
          eq(conversationRun.attempt, attempt),
          eq(conversationRun.status, "running"),
        ),
      );

    return (result.meta?.changes ?? 0) > 0;
  }

  async getPartialContent(runId: string, attempt: number): Promise<string | null> {
    const row = await this.database
      .select({ partial_content: conversationRun.partial_content })
      .from(conversationRun)
      .where(and(eq(conversationRun.id, runId), eq(conversationRun.attempt, attempt)))
      .get();

    return row?.partial_content ?? null;
  }

  async listActiveRunsUpdatedBefore(updatedBefore: string, limit: number): Promise<ChatRun[]> {
    const rows = await this.database
      .select()
      .from(conversationRun)
      .where(
        and(
          inArray(conversationRun.status, ["running", "cancelling"]),
          lt(conversationRun.updated_at, updatedBefore),
        ),
      )
      .orderBy(asc(conversationRun.updated_at))
      .limit(limit);

    return rows.map(formatRun);
  }

  async updateProvenance(
    runId: string,
    attempt: number,
    provenance: RunProvenance,
  ): Promise<ChatRun | null> {
    const row = await this.database
      .update(conversationRun)
      .set({ provenance_json: JSON.stringify(provenance), updated_at: new Date().toISOString() })
      .where(
        and(
          eq(conversationRun.id, runId),
          eq(conversationRun.attempt, attempt),
          inArray(conversationRun.status, UNSETTLED_STATUSES),
        ),
      )
      .returning()
      .get();

    return row ? formatRun(row) : null;
  }

  async listWaitingForUser(
    userId: number,
  ): Promise<Array<{ run: ChatRun; workspaceId: string | null; teammateId: string | null }>> {
    const rows = await this.database
      .select({
        ...getTableColumns(conversationRun),
        context_teammate_id: teammateContext.teammate_id,
        place_workspace_id: sql<
          string | null
        >`COALESCE(${project.workspace_id}, CASE WHEN ${teammateContext.scope_type} = 'workspace'
          THEN ${teammateContext.scope_id} END)`,
      })
      .from(conversationRun)
      .leftJoin(teammateContext, eq(teammateContext.id, conversationRun.teammate_context_id))
      .leftJoin(project, eq(project.id, conversationRun.project_id))
      .where(
        and(
          inArray(conversationRun.status, WAITING_STATUSES),
          isNull(conversationRun.project_task_id),
          or(
            eq(conversationRun.initiator_user_id, userId),
            eq(teammateContext.actor_user_id, userId),
          ),
        ),
      )
      .orderBy(desc(conversationRun.updated_at))
      .limit(100);

    return rows.map((row) => ({
      run: formatRun(row),
      workspaceId: row.place_workspace_id,
      teammateId: row.context_teammate_id,
    }));
  }

  async listForProjectTask(projectId: string, projectTaskId: string): Promise<ChatRun[]> {
    const rows = await this.database
      .select()
      .from(conversationRun)
      .where(
        and(
          eq(conversationRun.project_id, projectId),
          eq(conversationRun.project_task_id, projectTaskId),
        ),
      )
      .orderBy(asc(conversationRun.created_at), asc(conversationRun.id));

    return rows.map(formatRun);
  }

  async getEventCursor(runId: string): Promise<number> {
    const row = await this.database
      .select({ event_sequence: conversationRun.event_sequence })
      .from(conversationRun)
      .where(eq(conversationRun.id, runId))
      .get();

    return row?.event_sequence ?? 0;
  }

  async getEventWindow(runId: string): Promise<{ oldest: number | null; latest: number }> {
    const row = await this.database
      .select({
        oldest_sequence: sql<number | null>`MIN(${conversationRunEvent.sequence})`,
        latest_sequence: conversationRun.event_sequence,
      })
      .from(conversationRun)
      .leftJoin(conversationRunEvent, eq(conversationRunEvent.run_id, conversationRun.id))
      .where(eq(conversationRun.id, runId))
      .groupBy(conversationRun.id)
      .get();

    return {
      oldest: row?.oldest_sequence ?? null,
      latest: row?.latest_sequence ?? 0,
    };
  }

  async listEvents(runId: string, after: number, limit: number): Promise<ChatRunEvent[]> {
    const rows = await this.database
      .select()
      .from(conversationRunEvent)
      .where(and(eq(conversationRunEvent.run_id, runId), gt(conversationRunEvent.sequence, after)))
      .orderBy(asc(conversationRunEvent.sequence))
      .limit(limit);

    return rows.map(formatEvent);
  }

  async getForInteraction(conversationId: string, interactionId: string): Promise<ChatRun | null> {
    const row = await this.database
      .select(getTableColumns(conversationRun))
      .from(message)
      .innerJoin(conversationRun, eq(conversationRun.id, message.run_id))
      .where(
        and(
          eq(message.conversation_id, conversationId),
          eq(message.tool_call_id, interactionId),
          eq(conversationRun.last_message_id, message.id),
          inArray(conversationRun.status, WAITING_STATUSES),
        ),
      )
      .orderBy(desc(message.created_at), desc(message.id))
      .limit(1)
      .get();

    return row ? formatRun(row) : null;
  }

  private async getCommand(userId: number, commandId: string): Promise<CommandReceiptRow | null> {
    return (
      (await this.database
        .select({
          ...getTableColumns(conversationRun),
          command_id: conversationRunCommand.command_id,
          command_kind: conversationRunCommand.kind,
          input_digest: conversationRunCommand.input_digest,
          accepted_at: conversationRunCommand.accepted_at,
        })
        .from(conversationRunCommand)
        .innerJoin(conversationRun, eq(conversationRun.id, conversationRunCommand.run_id))
        .where(
          and(
            eq(conversationRunCommand.user_id, userId),
            eq(conversationRunCommand.command_id, commandId),
          ),
        )
        .get()) ?? null
    );
  }

  async findCommandReceipt(params: AcceptRunCommandParams): Promise<ChatRunCommandReceipt | null> {
    const existing = await this.getCommand(params.userId, params.commandId);

    if (!existing) {
      return null;
    }

    assertCompatibleCommand(existing, params);

    return formatReceipt(existing, true);
  }

  async getCommandReceipt(
    userId: number,
    commandId: string,
  ): Promise<ChatRunCommandReceipt | null> {
    const command = await this.getCommand(userId, commandId);

    return command ? formatReceipt(command, true) : null;
  }

  private allowsDelegation(
    delegationId: string | undefined,
    states: readonly DelegationState[],
  ): SQL | undefined {
    return delegationId
      ? exists(
          this.database
            .select({ found: sql`1` })
            .from(delegation)
            .where(and(eq(delegation.id, delegationId), inArray(delegation.state, states))),
        )
      : undefined;
  }

  private prepareReconciliation(
    runId: string,
    attempt: number,
    statuses: readonly ChatRunStatus[],
  ) {
    return this.database.run(sql`INSERT OR IGNORE INTO tasks (
         id, task_type, user_id, project_id, task_data, schedule_type,
         priority, created_by, status, attempts, max_attempts
       )
       SELECT ${`teammate_run_reconciliation_${runId}_${attempt}`}, ${TEAMMATE_RUN_RECONCILIATION_TASK_TYPE},
              ${conversationRun.initiator_user_id}, ${conversationRun.project_id},
              json_object('runId', ${conversationRun.id}, 'attempt', ${conversationRun.attempt}),
              'immediate', 4, 'system', 'pending', 0, 5
       FROM ${conversationRun}
       WHERE ${and(
         eq(conversationRun.id, runId),
         eq(conversationRun.attempt, attempt),
         inArray(conversationRun.status, statuses),
         or(
           sql`json_extract(${conversationRun.resolved_configuration_json}, '$.invocation.source') IN ('delegation', 'routine')`,
           and(
             eq(conversationRun.trigger, "schedule"),
             like(conversationRun.conversation_id, "recipe_%"),
           ),
         ),
       )}`);
  }

  private async acceptNewRun(params: AcceptRunCommandParams): Promise<ChatRunCommandReceipt> {
    const now = new Date().toISOString();
    const runId = `run_${generateId()}`;
    const runStatement = this.database.all<ConversationRunRow>(sql`INSERT INTO conversation_run (
         id, conversation_id, project_id, project_task_id, stage_id, initiator_user_id,
         teammate_context_id, computer_id, recipe_installation_id, resolved_configuration_json,
         spend_cap_credit_micros, status, attempt, event_sequence, trigger, created_at, updated_at
       ) SELECT ${runId}, ${params.conversationId}, ${params.projectId ?? null}, ${params.projectTaskId ?? null},
         ${params.stageId ?? null}, ${params.userId}, ${params.teammateContextId ?? null}, ${params.computerId ?? null},
         ${params.recipeInstallationId ?? null},
           ${params.resolvedConfiguration ? JSON.stringify(params.resolvedConfiguration) : null},
         ${params.spendCapCreditMicros ?? null}, 'accepted', 1, 1, ${params.trigger ?? "user"}, ${now}, ${now}
       WHERE ${this.allowsDelegation(params.delegationId, ["running"]) ?? sql`1`}
       RETURNING *`);
    const commandStatement = this.database
      .insert(conversationRunCommand)
      .values({
        id: generateId(),
        run_id: runId,
        user_id: params.userId,
        command_id: params.commandId,
        kind: params.kind,
        input_digest: params.digest,
        accepted_at: now,
      })
      .returning({ id: conversationRunCommand.id });
    const event = {
      id: `event_${generateId()}`,
      runId,
      type: "response.created",
      occurredAt: now,
      data: { status: "accepted" },
      expectedAttempt: 1,
    };

    try {
      const [[row]] = await this.database.batch([
        runStatement,
        commandStatement,
        prepareRunEvent(this.database, event),
        prepareRunEventTrim(this.database, runId),
      ]);

      if (!row) {
        throw new AssistantError("Failed to accept the run", ErrorType.DATABASE_ERROR);
      }

      return {
        protocolVersion: CHAT_RUN_PROTOCOL_VERSION,
        commandId: params.commandId,
        run: formatRun(row),
        kind: params.kind,
        acceptedAt: now,
        duplicate: false,
      };
    } catch (error) {
      const raced = await this.getCommand(params.userId, params.commandId);

      if (!raced) {
        throw error;
      }

      assertCompatibleCommand(raced, params);

      return formatReceipt(raced, true);
    }
  }

  private async acceptResume(
    params: AcceptRunCommandParams & { runId: string },
  ): Promise<ChatRunCommandReceipt> {
    const current = await this.getById(params.runId);

    if (
      !current ||
      current.conversationId !== params.conversationId ||
      current.projectId !== (params.projectId ?? null) ||
      current.projectTaskId !== (params.projectTaskId ?? null) ||
      !ownsResource(params.userId, current.initiatorUserId) ||
      !params.interactionId ||
      (current.status !== "awaiting_input" &&
        current.status !== "awaiting_approval" &&
        current.status !== "awaiting_takeover")
    ) {
      throw new AssistantError(
        "This run cannot accept that response",
        ErrorType.CONFLICT_ERROR,
        409,
      );
    }

    const now = new Date().toISOString();
    const canResume = and(
      eq(conversationRun.id, params.runId),
      eq(conversationRun.attempt, current.attempt),
      eq(conversationRun.status, current.status),
      exists(
        this.database
          .select({ found: sql`1` })
          .from(message)
          .where(
            and(
              eq(message.run_id, conversationRun.id),
              eq(message.id, conversationRun.last_message_id),
              eq(message.tool_call_id, params.interactionId),
              eq(message.role, "tool"),
              inArray(message.status, ["pending", "answered"]),
            ),
          ),
      ),
      this.allowsDelegation(params.delegationId, LIVE_DELEGATION_STATES),
    );
    const commandStatement = this.database.all<{
      id: string;
    }>(sql`INSERT INTO conversation_run_command (
         id, run_id, user_id, command_id, kind, input_digest, accepted_at
       )
       SELECT ${generateId()}, ${conversationRun.id}, ${params.userId}, ${params.commandId},
         ${params.kind}, ${params.digest}, ${now}
       FROM ${conversationRun}
       WHERE ${canResume}
       RETURNING id`);
    const nextAttempt = current.attempt + 1;
    const resolvedConfiguration = params.resolvedConfiguration ?? current.resolvedConfiguration;
    const runStatement = this.database
      .update(conversationRun)
      .set({
        status: "running",
        attempt: sql`${conversationRun.attempt} + 1`,
        updated_at: now,
        started_at: sql`COALESCE(${conversationRun.started_at}, ${now})`,
        terminal_reason: null,
        context_json: null,
        retry_json: null,
        interaction_kind: null,
        partial_content: null,
        resolved_configuration_json: resolvedConfiguration
          ? JSON.stringify(resolvedConfiguration)
          : null,
        event_sequence: sql`${conversationRun.event_sequence} + 1`,
      })
      .where(canResume)
      .returning();

    try {
      const event = {
        id: `event_${generateId()}`,
        runId: params.runId,
        type: "response.status_changed",
        occurredAt: now,
        data: { previousStatus: current.status, status: "running" },
        expectedAttempt: nextAttempt,
      };
      const consumeAnswerStatement = this.database
        .update(message)
        .set({ status: "resolved", updated_at: keepValue(message.updated_at) })
        .where(
          and(
            eq(message.run_id, params.runId),
            eq(message.tool_call_id, params.interactionId),
            eq(message.role, "tool"),
            eq(message.status, "answered"),
            exists(
              this.database
                .select({ found: sql`1` })
                .from(conversationRun)
                .where(
                  and(
                    eq(conversationRun.id, params.runId),
                    eq(conversationRun.attempt, nextAttempt),
                    eq(conversationRun.status, "running"),
                  ),
                ),
            ),
          ),
        );
      const [[command], [row]] = await this.database.batch([
        commandStatement,
        runStatement,
        consumeAnswerStatement,
        prepareRunEvent(this.database, event, { ignoreSequenceConflict: true }),
        prepareRunEventTrim(this.database, params.runId),
      ]);

      if (!command || !row) {
        throw new AssistantError(
          "The run changed before this response was accepted",
          ErrorType.CONFLICT_ERROR,
          409,
        );
      }

      return {
        protocolVersion: CHAT_RUN_PROTOCOL_VERSION,
        commandId: params.commandId,
        run: formatRun(row),
        kind: params.kind,
        acceptedAt: now,
        duplicate: false,
      };
    } catch (error) {
      const raced = await this.getCommand(params.userId, params.commandId);

      if (!raced) {
        throw error;
      }

      assertCompatibleCommand(raced, params);

      return formatReceipt(raced, true);
    }
  }

  async acceptCommand(params: AcceptRunCommandParams): Promise<ChatRunCommandReceipt> {
    const existing = await this.findCommandReceipt(params);

    if (existing) {
      return existing;
    }

    return params.runId
      ? this.acceptResume({ ...params, runId: params.runId })
      : this.acceptNewRun(params);
  }

  async acceptCancellation(params: AcceptRunCancellationParams): Promise<ChatRunCommandReceipt> {
    const compatibleParams: AcceptRunCommandParams = {
      commandId: params.commandId,
      conversationId: "",
      digest: params.digest,
      kind: "cancel",
      userId: params.userId,
      runId: params.runId,
    };
    const existing = await this.getCommand(params.userId, params.commandId);

    if (existing) {
      compatibleParams.conversationId = existing.conversation_id;
      assertCompatibleCommand(existing, compatibleParams);

      return formatReceipt(existing, true);
    }

    const current = await this.getById(params.runId);

    if (
      !current ||
      current.attempt !== params.expectedAttempt ||
      isTerminalChatRunStatus(current.status)
    ) {
      throw new AssistantError(
        "The run attempt changed before cancellation was accepted",
        ErrorType.CONFLICT_ERROR,
        409,
      );
    }

    compatibleParams.conversationId = current.conversationId;
    const now = new Date().toISOString();
    const nextStatus =
      current.status === "accepted" ||
      current.status === "awaiting_input" ||
      current.status === "awaiting_approval" ||
      current.status === "awaiting_takeover"
        ? "cancelled"
        : "cancelling";
    const commandStatement = this.database.all<{
      id: string;
    }>(sql`INSERT INTO conversation_run_command (
         id, run_id, user_id, command_id, kind, input_digest, accepted_at
       )
       SELECT ${generateId()}, ${conversationRun.id}, ${params.userId}, ${params.commandId},
         'cancel', ${params.digest}, ${now}
       FROM ${conversationRun}
       WHERE ${conversationRun.id} = ${params.runId} AND ${conversationRun.attempt} = ${params.expectedAttempt}
       RETURNING id`);
    const cancelsImmediately = inArray(conversationRun.status, ["accepted", ...WAITING_STATUSES]);
    const runStatement = this.database
      .update(conversationRun)
      .set({
        status: sql`CASE WHEN ${cancelsImmediately} THEN 'cancelled' ELSE 'cancelling' END`,
        updated_at: now,
        completed_at: sql`CASE WHEN ${cancelsImmediately} THEN ${now} ELSE ${conversationRun.completed_at} END`,
        cancellation_requested_at: now,
        event_sequence: sql`${conversationRun.event_sequence} + 1`,
      })
      .where(
        and(
          eq(conversationRun.id, params.runId),
          eq(conversationRun.attempt, params.expectedAttempt),
          inArray(conversationRun.status, ACTIVE_STATUSES),
        ),
      )
      .returning();

    try {
      const event = {
        id: `event_${generateId()}`,
        runId: params.runId,
        type: "response.status_changed",
        occurredAt: now,
        data: { previousStatus: current.status, status: nextStatus },
        expectedAttempt: params.expectedAttempt,
      };
      const [[command], [transitioned]] = await this.database.batch([
        commandStatement,
        runStatement,
        prepareRunEvent(this.database, event, { ignoreSequenceConflict: true }),
        this.prepareReconciliation(params.runId, params.expectedAttempt, ["cancelled"]),
        prepareRunEventTrim(this.database, params.runId),
      ]);

      if (!command) {
        throw new AssistantError(
          "The run attempt changed before cancellation was accepted",
          ErrorType.CONFLICT_ERROR,
          409,
        );
      }

      const settled = transitioned ? formatRun(transitioned) : await this.getById(params.runId);

      if (!settled || settled.attempt !== params.expectedAttempt) {
        throw new AssistantError(
          "The run attempt changed before cancellation was accepted",
          ErrorType.CONFLICT_ERROR,
          409,
        );
      }

      return {
        protocolVersion: CHAT_RUN_PROTOCOL_VERSION,
        commandId: params.commandId,
        run: settled,
        kind: "cancel",
        acceptedAt: now,
        duplicate: false,
      };
    } catch (error) {
      const raced = await this.getCommand(params.userId, params.commandId);

      if (!raced) {
        throw error;
      }

      assertCompatibleCommand(raced, compatibleParams);

      return formatReceipt(raced, true);
    }
  }

  async transition(params: {
    runId: string;
    attempt: number;
    status: ChatRunStatus;
    terminalReason?: string | null;
    lastMessageId?: string | null;
    interactionKind?: ChatRunInteractionKind | null;
  }): Promise<ChatRun | null> {
    const current = await this.getById(params.runId);
    const status =
      current?.status === "cancelling" &&
      params.status !== "accepted" &&
      params.status !== "running" &&
      params.status !== "cancelling"
        ? "cancelled"
        : params.status;
    const terminalReason = status === params.status ? params.terminalReason : "Run cancelled";

    if (
      !current ||
      current.attempt !== params.attempt ||
      isTerminalChatRunStatus(current.status) ||
      !canTransitionChatRun(current.status, status)
    ) {
      return null;
    }

    const now = new Date().toISOString();
    const updateStatement = this.database
      .update(conversationRun)
      .set({
        status,
        updated_at: now,
        started_at:
          status === "running" ? sql`COALESCE(${conversationRun.started_at}, ${now})` : undefined,
        completed_at: isTerminalChatRunStatus(status) ? now : undefined,
        terminal_reason: terminalReason?.slice(0, 500) ?? null,
        last_message_id: params.lastMessageId ?? undefined,
        interaction_kind: params.interactionKind ?? null,
        retry_json: null,
        partial_content: null,
        event_sequence: sql`${conversationRun.event_sequence} + 1`,
      })
      .where(
        and(
          eq(conversationRun.id, params.runId),
          eq(conversationRun.attempt, params.attempt),
          eq(conversationRun.status, current.status),
        ),
      )
      .returning();
    const event = {
      id: `event_${generateId()}`,
      runId: params.runId,
      type: "response.status_changed",
      occurredAt: now,
      data: {
        previousStatus: current.status,
        status,
        terminalReason: terminalReason?.slice(0, 500) ?? null,
        lastMessageId: params.lastMessageId ?? null,
        interactionKind: params.interactionKind ?? null,
      },
      expectedAttempt: params.attempt,
    };
    const [[transitioned]] = await this.database.batch([
      updateStatement,
      prepareRunEvent(this.database, event, { ignoreSequenceConflict: true }),
      this.prepareReconciliation(params.runId, params.attempt, SETTLED_OR_WAITING_STATUSES),
      prepareRunEventTrim(this.database, params.runId),
    ]);

    if (!transitioned) {
      return null;
    }

    return formatRun(transitioned);
  }
}

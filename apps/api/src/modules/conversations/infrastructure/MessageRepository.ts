import { SEARCHABLE_CONVERSATION_TYPES } from "@ngriffin_uk/polychat-schemas";
import { generateId, hasDefinedValue } from "@ngriffin_uk/polychat-utility-core";
import { escapeSqlLikePattern } from "@ngriffin_uk/polychat-utility-server/sql";
import {
  nonEmptyToolCallsOrNull,
  serialiseToolCallArguments,
} from "@ngriffin_uk/polychat-utility-server/tool-calls";
import {
  type SQL,
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  getTableColumns,
  inArray,
  ne,
  sql,
  isNull,
  not,
  notExists,
} from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { SQLiteInsertValue } from "drizzle-orm/sqlite-core";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import {
  conversation as conversationTable,
  conversationRun,
  message as messageTable,
  teammateContext,
} from "~/infrastructure/database/schema";
import {
  requiredColumn,
  rawColumns,
  excluded,
  follows,
  isInList,
  precedes,
  storedColumns,
  typedColumn,
} from "~/infrastructure/database/sql";
import { forgetConversationReads } from "~/modules/conversations/infrastructure/conversation-read-window";
import { prepareRunEventAppend } from "~/modules/conversations/infrastructure/run-event-statements";
import { publishMessageChanged } from "~/modules/sync/application/conversation-events";
import type { Message } from "~/types";

const liveTurnOrderExpression = sql`CASE WHEN json_valid(${messageTable.data})
  THEN CAST(json_extract(${messageTable.data}, '$.realtime.turnStartedAt') AS INTEGER) END`;

const messageOrderExpression = sql`COALESCE(${liveTurnOrderExpression}, ${messageTable.timestamp},
  CAST(strftime('%s', ${messageTable.created_at}) AS INTEGER) * 1000)`;

const liveSequenceOrderExpression = sql`CASE WHEN json_valid(${messageTable.data})
  THEN CAST(json_extract(${messageTable.data}, '$.realtime.sequence') AS INTEGER) END`;

const messageSequenceExpression = sql`COALESCE(${liveSequenceOrderExpression}, 0)`;

const messageTimestampTieExpression = sql`COALESCE(${messageTable.timestamp}, 0)`;

const messagePosition = [
  messageOrderExpression,
  messageSequenceExpression,
  messageTimestampTieExpression,
  messageTable.created_at,
  messageTable.id,
];
const oldestFirst = messagePosition.map((expression) => asc(expression));
const newestFirst = messagePosition.map((expression) => desc(expression));

const messageColumns = storedColumns(messageTable);

const UPDATABLE_COLUMNS = [
  "is_archived",
  "content",
  "status",
  "tool_calls",
  "citations",
  "log_id",
  "data",
  "parent_message_id",
  "tool_call_id",
  "tool_call_arguments",
  "app",
  "mode",
  "platform",
  "model",
  "name",
  "timestamp",
  "usage",
  "provenance_json",
  "parts",
] as const;

export interface ConversationMessageMetadata {
  last_message_id: string | null;
  message_count: number;
}

interface StoredMessageWrite {
  id: string;
  role: string;
  content: string | Record<string, unknown>;
  data?: Partial<Message>;
}

export interface ConversationExcerptRow {
  conversation_id: string;
  title: string | null;
  role: "user" | "assistant";
  content: string;
  created_at: string;
}

const currentIsoTimestamp = sql<string>`strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;

function messageValues(
  conversationId: string,
  message: StoredMessageWrite,
): SQLiteInsertValue<typeof messageTable> {
  const data = message.data ?? {};

  return {
    id: message.id,
    conversation_id: conversationId,
    run_id: data.run_id || null,
    parent_message_id: data.parent_message_id || null,
    role: sql`${message.role}`,
    content:
      typeof message.content === "object" ? JSON.stringify(message.content) : message.content,
    name: data.name || null,
    tool_calls: nonEmptyToolCallsOrNull(data.tool_calls),
    citations: data.citations || null,
    model: data.model || null,
    status: data.status || null,
    timestamp: data.timestamp || null,
    platform: sql`${data.platform || null}`,
    mode: sql`${data.mode || null}`,
    log_id: data.log_id || null,
    data: data.data || null,
    usage: data.usage || null,
    provenance_json: data.provenance ? JSON.stringify(data.provenance) : null,
    tool_call_id: data.tool_call_id || null,
    tool_call_arguments: sql`${serialiseToolCallArguments(data.tool_call_arguments)}`,
    app: data.app || null,
    parts: data.parts || null,
    created_at: currentIsoTimestamp,
    updated_at: currentIsoTimestamp,
  };
}

function messageChanges(updates: Record<string, unknown>): Record<string, SQL> {
  return Object.fromEntries(
    UPDATABLE_COLUMNS.filter((column) => updates[column] !== undefined).map((column) => {
      const value = updates[column];
      const stored = typeof value === "object" && value !== null ? JSON.stringify(value) : value;

      return [column, sql`${stored}`];
    }),
  );
}

const KEPT_ON_REPLACE = new Set(["id", "is_archived", "created_at", "updated_at"]);

const replacedMessageColumns = {
  ...Object.fromEntries(
    Object.values(getTableColumns(messageTable))
      .filter((column) => !KEPT_ON_REPLACE.has(column.name))
      .map((column) => [column.name, excluded(column)]),
  ),
  run_id: sql`COALESCE(${excluded(messageTable.run_id)}, ${messageTable.run_id})`,
};

function isActiveIn(conversationId: string): SQL | undefined {
  return and(eq(messageTable.conversation_id, conversationId), eq(messageTable.is_archived, false));
}

function uniqueIds(ids: readonly string[]): string[] {
  return [...new Set(ids.filter(Boolean))];
}

export class MessageRepository extends BaseRepository {
  private latestActiveMessage(
    conversationId: string,
    column: typeof messageTable.id | typeof messageTable.created_at,
  ): SQL<string | null> {
    return sql`${this.database
      .select({ value: column })
      .from(messageTable)
      .where(isActiveIn(conversationId))
      .orderBy(...newestFirst)
      .limit(1)}`;
  }

  private activeMessageCount(conversationId: string): SQL<number> {
    return sql`${this.database
      .select({ value: count() })
      .from(messageTable)
      .where(isActiveIn(conversationId))}`;
  }

  private createdEvent(runId: string, message: StoredMessageWrite) {
    return prepareRunEventAppend(this.database, {
      id: `event_${generateId()}`,
      runId,
      type: "message.created",
      occurredAt: new Date().toISOString(),
      data: {
        messageId: message.id,
        role: message.role,
        status: message.data?.status ?? null,
      },
    });
  }

  private prepareMessageInserts(
    conversationId: string,
    messages: StoredMessageWrite[],
    conflictMode: "error" | "ignore" = "error",
  ): BatchItem<"sqlite">[] {
    return messages.flatMap((message) => {
      const insert = this.database
        .insert(messageTable)
        .values(messageValues(conversationId, message));
      const runId = message.data?.run_id;

      return [
        conflictMode === "ignore" ? insert.onConflictDoNothing() : insert,
        ...(runId ? this.createdEvent(runId, message) : []),
      ];
    });
  }

  public async createMessagesAndUpdateConversation(
    conversationId: string,
    messages: StoredMessageWrite[],
  ): Promise<void> {
    const lastMessage = messages.at(-1);

    if (!lastMessage) {
      return;
    }

    await this.executeStatements([
      ...this.prepareMessageInserts(conversationId, messages),
      this.database
        .update(conversationTable)
        .set({
          last_message_id: lastMessage.id,
          last_message_at: sql`datetime('now')`,
          message_count: sql`${conversationTable.message_count} + ${messages.length}`,
        })
        .where(eq(conversationTable.id, conversationId)),
    ]);

    forgetConversationReads();
  }

  public async createProjectedMessage(
    conversationId: string,
    message: StoredMessageWrite,
  ): Promise<void> {
    await this.executeStatements([
      ...this.prepareMessageInserts(conversationId, [message], "ignore"),
      this.database
        .update(conversationTable)
        .set({
          last_message_id: this.latestActiveMessage(conversationId, messageTable.id),
          last_message_at: this.latestActiveMessage(conversationId, messageTable.created_at),
          message_count: this.activeMessageCount(conversationId),
        })
        .where(
          and(
            eq(conversationTable.id, conversationId),
            exists(
              this.database
                .select({ found: sql`1` })
                .from(messageTable)
                .where(
                  and(
                    eq(messageTable.id, message.id),
                    eq(messageTable.conversation_id, conversationId),
                  ),
                ),
            ),
          ),
        ),
    ]);

    forgetConversationReads();

    await publishMessageChanged({ env: this.env }, conversationId, {
      messageId: message.id,
      role: message.role,
    });
  }

  public async createCompactionAndArchiveMessages(
    conversationId: string,
    messages: StoredMessageWrite[],
    messageIdsToArchive: string[],
  ): Promise<void> {
    if (messages.length === 0 || messageIdsToArchive.length === 0) {
      return;
    }

    const archiveIds = uniqueIds(messageIdsToArchive);

    if (archiveIds.length === 0) {
      return;
    }

    await this.executeStatements([
      ...this.prepareMessageInserts(conversationId, messages),
      this.database
        .update(messageTable)
        .set({ is_archived: true })
        .where(
          and(
            eq(messageTable.conversation_id, conversationId),
            isInList(messageTable.id, archiveIds),
          ),
        ),
      this.database
        .update(conversationTable)
        .set({
          last_message_id: this.latestActiveMessage(conversationId, messageTable.id),
          last_message_at: sql`CASE WHEN ${this.activeMessageCount(conversationId)} > 0 THEN datetime('now') END`,
          message_count: this.activeMessageCount(conversationId),
        })
        .where(eq(conversationTable.id, conversationId)),
    ]);

    forgetConversationReads();
  }

  public async replaceConversationMessages(
    conversationId: string,
    messages: StoredMessageWrite[],
    conversation: {
      last_message_id: string | null;
      last_message_at: string | null;
      message_count: number;
    },
  ): Promise<boolean> {
    const keptIds = uniqueIds(messages.map((message) => message.id));
    const [, ...results] = await this.database.batch([
      this.database
        .delete(messageTable)
        .where(
          and(
            eq(messageTable.conversation_id, conversationId),
            not(isInList(messageTable.id, keptIds)),
          ),
        ),
      ...messages.map((message) =>
        this.database
          .insert(messageTable)
          .values(messageValues(conversationId, message))
          .onConflictDoUpdate({
            target: messageTable.id,
            set: replacedMessageColumns,
            setWhere: eq(messageTable.conversation_id, excluded(messageTable.conversation_id)),
          })
          .returning({ id: messageTable.id }),
      ),
      this.database
        .update(conversationTable)
        .set({
          last_message_id: conversation.last_message_id,
          last_message_at: conversation.last_message_at,
          message_count: conversation.message_count,
        })
        .where(eq(conversationTable.id, conversationId)),
    ]);

    forgetConversationReads();

    return results
      .slice(0, messages.length)
      .every((written) => Array.isArray(written) && written.length > 0);
  }

  public async createMessage(
    messageId: string,
    conversationId: string,
    role: string,
    content: string | Record<string, unknown>,
    messageData: Partial<Message> = {},
  ): Promise<Record<string, unknown> | null> {
    const message = { id: messageId, role, content, data: messageData };
    const [rows] = await this.database.batch([
      this.database
        .insert(messageTable)
        .values(messageValues(conversationId, message))
        .returning(messageColumns),
      ...(messageData.run_id ? this.createdEvent(messageData.run_id, message) : []),
    ]);

    await publishMessageChanged({ env: this.env }, conversationId, { messageId, role });

    return rows[0] ?? null;
  }

  public async getMessage(messageId: string): Promise<Record<string, unknown> | null> {
    const row = await this.database
      .select(messageColumns)
      .from(messageTable)
      .where(eq(messageTable.id, messageId))
      .get();

    return row ?? null;
  }

  public async getLatestPendingToolMessage(
    conversationId: string,
    toolNames?: readonly string[],
  ): Promise<Record<string, unknown> | null> {
    if (toolNames?.length === 0) {
      return null;
    }

    const row = await this.database
      .select(messageColumns)
      .from(messageTable)
      .where(
        and(
          isActiveIn(conversationId),
          eq(messageTable.role, "tool"),
          eq(messageTable.status, "pending"),
          toolNames ? inArray(messageTable.name, toolNames) : undefined,
        ),
      )
      .orderBy(...newestFirst)
      .limit(1)
      .get();

    return row ?? null;
  }

  public async listPendingToolCallsForRuns(
    runIds: readonly string[],
  ): Promise<Array<{ run_id: string; name: string | null; content: string | null }>> {
    if (runIds.length === 0) {
      return [];
    }

    return this.database
      .select({
        run_id: requiredColumn(messageTable.run_id),
        name: messageTable.name,
        content: messageTable.content,
      })
      .from(messageTable)
      .where(
        and(
          inArray(messageTable.run_id, runIds),
          eq(messageTable.role, "tool"),
          eq(messageTable.status, "pending"),
          eq(messageTable.is_archived, false),
        ),
      )
      .orderBy(...newestFirst);
  }

  public async getLatestProjectTaskInteractionMessage(
    conversationId: string,
  ): Promise<Record<string, unknown> | null> {
    return (
      (await this.database
        .select(messageColumns)
        .from(messageTable)
        .where(
          and(
            eq(messageTable.conversation_id, conversationId),
            eq(messageTable.role, "tool"),
            eq(messageTable.is_archived, false),
            sql`json_valid(${messageTable.data})`,
            sql`json_extract(${messageTable.data}, '$.humanInTheLoop.type') IN ('question', 'approval')`,
            sql`json_extract(${messageTable.data}, '$.humanInTheLoop.interactionId') IS NOT NULL`,
          ),
        )
        .orderBy(...newestFirst)
        .limit(1)
        .get()) ?? null
    );
  }

  private positionOf(conversationId: string, messageId: string): SQL {
    return sql`${this.database
      .select({
        order: messageOrderExpression,
        sequence: messageSequenceExpression,
        timestamp: messageTimestampTieExpression,
        createdAt: messageTable.created_at,
        id: messageTable.id,
      })
      .from(messageTable)
      .where(
        and(eq(messageTable.conversation_id, conversationId), eq(messageTable.id, messageId)),
      )}`;
  }

  public async getConversationMessages(
    conversationId: string,
    limit = 50,
    after?: string,
    options?: {
      includeArchived?: boolean;
    },
  ): Promise<Record<string, unknown>[]> {
    const messages = this.database
      .select(messageColumns)
      .from(messageTable)
      .where(
        and(
          eq(messageTable.conversation_id, conversationId),
          options?.includeArchived ? undefined : eq(messageTable.is_archived, false),
          after ? follows(messagePosition, this.positionOf(conversationId, after)) : undefined,
        ),
      )
      .orderBy(...oldestFirst);

    return limit ? messages.limit(limit) : messages;
  }

  public async getRecentUserMessageContents(
    conversationId: string,
    limit: number,
  ): Promise<unknown[]> {
    const rows = await this.database
      .select({ content: messageTable.content })
      .from(messageTable)
      .where(and(eq(messageTable.conversation_id, conversationId), eq(messageTable.role, "user")))
      .orderBy(...newestFirst)
      .limit(limit);

    return rows.map((row) => row.content);
  }

  public async getMemoryReflectionInput(input: {
    conversationId: string;
    runId: string;
    contextId: string;
    userId: number;
  }): Promise<Record<string, unknown> | null> {
    const rows = await this.database
      .select({ ...messageColumns, reflection_source_trusted: sql<number>`1` })
      .from(messageTable)
      .where(
        and(
          eq(messageTable.conversation_id, input.conversationId),
          eq(messageTable.run_id, input.runId),
          eq(messageTable.role, "user"),
          exists(
            this.database
              .select({ found: sql`1` })
              .from(conversationRun)
              .where(
                and(
                  eq(conversationRun.id, messageTable.run_id),
                  eq(conversationRun.conversation_id, messageTable.conversation_id),
                  eq(conversationRun.teammate_context_id, input.contextId),
                  eq(conversationRun.initiator_user_id, input.userId),
                  eq(conversationRun.trigger, "user"),
                ),
              ),
          ),
        ),
      )
      .orderBy(...newestFirst)
      .limit(1);

    return rows[0] ?? null;
  }

  public async getMemoryReflectionMessages(input: {
    conversationId: string;
    contextId: string;
    userId: number;
    afterMessageId: string | null;
    throughMessageId: string;
  }): Promise<Record<string, unknown>[]> {
    return this.database.all<Record<string, unknown>>(sql`WITH ordered AS (
      SELECT id, ROW_NUMBER() OVER (ORDER BY ${sql.join(oldestFirst, sql`, `)}) AS position
      FROM message WHERE conversation_id = ${input.conversationId}
    ) SELECT m.*,
      CASE WHEN m.role = 'user' AND r.conversation_id = m.conversation_id
        AND r.teammate_context_id = ${input.contextId} AND r.initiator_user_id = ${input.userId} AND r.trigger = 'user'
        THEN 1 ELSE 0 END AS reflection_source_trusted
      FROM ordered o JOIN message m ON m.id = o.id LEFT JOIN conversation_run r ON r.id = m.run_id
      WHERE o.position > COALESCE((SELECT position FROM ordered WHERE id = ${input.afterMessageId}), 0)
        AND o.position <= (SELECT position FROM ordered WHERE id = ${input.throughMessageId})
      ORDER BY o.position LIMIT 64`);
  }

  public async getConversationMessagesBefore(
    conversationId: string,
    limit: number,
    before?: string,
    options?: {
      includeArchived?: boolean;
    },
  ): Promise<Record<string, unknown>[]> {
    const messages = await this.database
      .select(messageColumns)
      .from(messageTable)
      .where(
        and(
          eq(messageTable.conversation_id, conversationId),
          options?.includeArchived ? undefined : eq(messageTable.is_archived, false),
          before ? precedes(messagePosition, this.positionOf(conversationId, before)) : undefined,
        ),
      )
      .orderBy(...newestFirst)
      .limit(limit);

    return messages.reverse();
  }

  public async getMessages(
    conversationId: string,
    limit = 50,
    after?: string,
    options?: {
      includeArchived?: boolean;
    },
  ): Promise<Record<string, unknown>[]> {
    return this.getConversationMessages(conversationId, limit, after, options);
  }

  public async getRunMessages(
    conversationId: string,
    runId: string,
  ): Promise<Record<string, unknown>[]> {
    return this.database
      .select(messageColumns)
      .from(messageTable)
      .where(and(eq(messageTable.conversation_id, conversationId), eq(messageTable.run_id, runId)))
      .orderBy(...oldestFirst);
  }

  public async archiveMessages(conversationId: string, messageIds: string[]): Promise<void> {
    if (messageIds.length === 0) {
      return;
    }

    await this.database
      .update(messageTable)
      .set({ is_archived: true })
      .where(
        and(eq(messageTable.conversation_id, conversationId), inArray(messageTable.id, messageIds)),
      );
  }

  public async updateMessage(
    conversationId: string,
    messageId: string,
    updates: Record<string, unknown>,
  ): Promise<void> {
    const changes = messageChanges(updates);

    if (!hasDefinedValue(changes)) {
      return;
    }

    const existing = await this.getMessage(messageId);
    const runId =
      existing?.conversation_id === conversationId && typeof existing.run_id === "string"
        ? existing.run_id
        : null;
    const update = this.database
      .update(messageTable)
      .set(changes)
      .where(and(eq(messageTable.id, messageId), eq(messageTable.conversation_id, conversationId)));

    if (!runId) {
      await update;

      return;
    }

    await this.database.batch([
      update,
      ...prepareRunEventAppend(this.database, {
        id: `event_${generateId()}`,
        runId,
        type: "message.updated",
        occurredAt: new Date().toISOString(),
        data: {
          messageId,
          changedFields: Object.keys(updates).sort(),
        },
      }),
    ]);

    await publishMessageChanged({ env: this.env }, conversationId, { messageId });
  }

  public async deleteMessage(messageId: string): Promise<void> {
    await this.database.delete(messageTable).where(eq(messageTable.id, messageId));
  }

  public async deleteMessages(conversationId: string, messageIds: string[]): Promise<void> {
    const uniqueMessageIds = uniqueIds(messageIds);

    if (uniqueMessageIds.length === 0) {
      return;
    }

    await this.database
      .delete(messageTable)
      .where(
        and(
          eq(messageTable.conversation_id, conversationId),
          isInList(messageTable.id, uniqueMessageIds),
        ),
      );
  }

  public async getConversationMessageMetadata(
    conversationId: string,
  ): Promise<ConversationMessageMetadata> {
    const result = await this.database
      .select({
        message_count: count(),
        last_message_id: this.latestActiveMessage(conversationId, messageTable.id),
      })
      .from(messageTable)
      .where(isActiveIn(conversationId))
      .get();

    return {
      last_message_id: result?.last_message_id ?? null,
      message_count: result?.message_count ?? 0,
    };
  }

  public async countMessagesOwnedByOtherConversations(
    conversationId: string,
    messageIds: string[],
  ): Promise<number> {
    const uniqueMessageIds = uniqueIds(messageIds);

    if (uniqueMessageIds.length === 0) {
      return 0;
    }

    const result = await this.database
      .select({ foreign_count: count() })
      .from(messageTable)
      .where(
        and(
          isInList(messageTable.id, uniqueMessageIds),
          ne(messageTable.conversation_id, conversationId),
        ),
      )
      .get();

    return result?.foreign_count ?? 0;
  }

  public async getChildMessages(
    parentMessageId: string,
    limit = 50,
  ): Promise<Record<string, unknown>[]> {
    return this.database
      .select(messageColumns)
      .from(messageTable)
      .where(eq(messageTable.parent_message_id, parentMessageId))
      .orderBy(asc(messageTable.created_at))
      .limit(limit);
  }

  public async searchConversationExcerpts(params: {
    userId: number;
    projectId: string | null;
    groupId?: string;
    terms: readonly string[];
    excludeConversationId?: string;
    limit: number;
  }): Promise<ConversationExcerptRow[]> {
    if (params.terms.length === 0) {
      return [];
    }

    return this.database
      .select({
        conversation_id: messageTable.conversation_id,
        title: conversationTable.title,
        role: typedColumn<ConversationExcerptRow["role"]>(messageTable.role),
        content: messageTable.content,
        created_at: messageTable.created_at,
      })
      .from(messageTable)
      .innerJoin(conversationTable, eq(messageTable.conversation_id, conversationTable.id))
      .where(
        and(
          params.projectId
            ? and(
                eq(conversationTable.project_id, params.projectId),
                notExists(
                  this.database
                    .select({ found: sql`1` })
                    .from(teammateContext)
                    .where(
                      and(
                        eq(teammateContext.home_conversation_id, conversationTable.id),
                        ne(teammateContext.actor_user_id, params.userId),
                      ),
                    ),
                ),
              )
            : and(
                isNull(conversationTable.project_id),
                eq(conversationTable.user_id, params.userId),
              ),
          params.groupId ? eq(conversationTable.group_id, params.groupId) : undefined,
          eq(conversationTable.is_archived, false),
          inArray(conversationTable.type, SEARCHABLE_CONVERSATION_TYPES),
          ne(conversationTable.id, params.excludeConversationId ?? ""),
          inArray(messageTable.role, ["user", "assistant"]),
          ...params.terms.map(
            (term) =>
              sql`${messageTable.content} LIKE ${`%${escapeSqlLikePattern(term)}%`} ESCAPE '\\'`,
          ),
        ),
      )
      .orderBy(desc(messageTable.created_at))
      .limit(params.limit);
  }

  public async getMessageById(messageId: string): Promise<{
    message: Record<string, unknown>;
    conversation_id: string;
    user_id: number;
  } | null> {
    const result = await this.database
      .select({
        message: rawColumns(messageTable, [
          "id",
          "role",
          "content",
          "model",
          "name",
          "tool_calls",
          "citations",
          "status",
          "timestamp",
          "platform",
          "mode",
          "tool_call_id",
          "is_archived",
          "data",
          "parts",
          "usage",
          "log_id",
        ]),
        conversation_id: conversationTable.id,
        user_id: conversationTable.user_id,
      })
      .from(messageTable)
      .innerJoin(conversationTable, eq(messageTable.conversation_id, conversationTable.id))
      .where(eq(messageTable.id, messageId))
      .get();

    return result ?? null;
  }
}

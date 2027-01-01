import {
  LISTED_CONVERSATION_TYPES,
  SEARCHABLE_CONVERSATION_TYPES,
  type ConversationThread,
  type ConversationArchiveFilter,
  type ConversationSubject,
  type ConversationSortBy,
  type ConversationType,
  type ListPage,
  type ModelTier,
  type PermissionMode,
  toListPage,
} from "@ngriffin_uk/polychat-schemas";
import { compareNaturalText, sortCopy, hasDefinedValue } from "@ngriffin_uk/polychat-utility-core";
import { escapeSqlLikePattern } from "@ngriffin_uk/polychat-utility-server/sql";
import {
  type SQL,
  and,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  ne,
  notExists,
  or,
  sql,
  not,
} from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { collectionReference } from "~/infrastructure/database/resource-storage";
import {
  conversation as conversationTable,
  message,
  project,
  resourceCollection,
  resourceGrant,
  teammateContext,
  trainingExamples,
  userResourceState,
  workspace,
  conversationRun,
  teammateGroupMember,
} from "~/infrastructure/database/schema";
import {
  currentTimestamp,
  keepValue,
  precedes,
  storedColumns,
} from "~/infrastructure/database/sql";
import {
  forgetConversationReads,
  readConversationOnce,
} from "~/modules/conversations/infrastructure/conversation-read-window";
import {
  isSnoozed,
  nextResponseArrived,
} from "~/modules/conversations/infrastructure/conversation-snooze";
import { publishUserEvent } from "~/modules/sync/application/conversation-events";

const related = alias(conversationTable, "related");
const cursor = alias(conversationTable, "cursor");
const cursorState = alias(userResourceState, "cursor_state");
const parent = alias(conversationTable, "parent");

export type { ConversationArchiveFilter, ConversationSortBy } from "@ngriffin_uk/polychat-schemas";

export interface PersonalConversationFilter {
  archiveFilter?: ConversationArchiveFilter;
  query?: string;
  updatedAfter?: string;
  teammateThreads?: "include" | "exclude";
}

export interface ListUserConversationsOptions extends PersonalConversationFilter {
  limit?: number;
  after?: string;
  sortBy?: ConversationSortBy;
}

const conversationColumns = storedColumns(conversationTable);

export type ConversationChanges = Partial<
  Pick<
    typeof conversationTable.$inferInsert,
    | "title"
    | "is_archived"
    | "last_message_id"
    | "last_message_at"
    | "message_count"
    | "is_public"
    | "share_id"
    | "shared_through"
    | "model_id"
    | "model_tier"
    | "permission_mode"
    | "brief_document_id"
  >
>;

function ownPersonalConversation(userId: number): SQL | undefined {
  return and(eq(conversationTable.user_id, userId), isNull(conversationTable.project_id));
}

function conversationRowId(row: Record<string, unknown>): string {
  return typeof row.id === "string" ? row.id : "";
}

export interface SetConversationsArchivedOptions {
  archived: boolean;
  query?: string;
  updatedAfter?: string;
  teammateThreads?: "include" | "exclude";
}

export interface CreateConversationOptions {
  parent_conversation_id?: string;
  parent_message_id?: string;
  project_id?: string;
  type?: ConversationType;
  model_id?: string | null;
  model_tier?: ModelTier | null;
  permission_mode?: PermissionMode;
  subject?: ConversationSubject | null;
  group_id?: string;
}

export interface GlobalConversationSearchRow {
  id: string;
  title: string | null;
  updated_at: string | null;
  project_id: string | null;
  project_name: string | null;
  workspace_id: string | null;
  workspace_name: string | null;
  is_pinned: number;
  is_unread: number;
  snoozed_until: string | null;
  snoozed_next_response_at: string | null;
  next_response_arrived: number;
  group: string | null;
  type: ConversationType;
  parent_conversation_id: string | null;
  parent_title: string | null;
}

export class ConversationRepository extends BaseRepository {
  public async markUnreadForUser(conversationId: string, userId: number): Promise<void> {
    await this.database
      .insert(userResourceState)
      .values({
        resource_type: "conversation",
        conversation_id: conversationId,
        user_id: userId,
        is_unread: true,
        updated_at: currentTimestamp,
      })
      .onConflictDoUpdate({
        target: [userResourceState.conversation_id, userResourceState.user_id],
        targetWhere: sql`conversation_id IS NOT NULL`,
        set: { is_unread: true, revision: sql`${userResourceState.revision} + 1` },
      });
    forgetConversationReads();
    publishUserEvent({ env: this.env }, userId, "conversation.unread_changed", { conversationId });
  }

  public async createConversation(
    conversationId: string,
    userId: number,
    title?: string,
    options: CreateConversationOptions = {},
  ): Promise<Record<string, unknown> | null> {
    const parentConversationId = options.parent_conversation_id;
    const parentMessageId = options.parent_message_id;
    const projectId = options.project_id;
    const type = options.type ?? "chat";
    const modelId = options.model_id ?? null;
    const modelTier = options.model_tier ?? null;
    const permissionMode = options.permission_mode ?? "auto_accept_edits";
    const subject = options.subject ?? null;

    const result =
      (await this.database
        .insert(conversationTable)
        .values({
          id: conversationId,
          user_id: userId,
          type,
          title: title ?? null,
          parent_conversation_id: parentConversationId ?? null,
          parent_message_id: parentMessageId ?? null,
          project_id: projectId ?? null,
          model_id: modelId,
          model_tier: modelTier,
          permission_mode: permissionMode,
          subject_type: subject?.type ?? null,
          subject_id: subject?.id ?? null,
          group_id: options.group_id ?? null,
          group_assigned_by_user_id: options.group_id ? userId : null,
          group_assigned_at: options.group_id ? currentTimestamp : null,
        })
        .returning(conversationColumns)
        .get()) ?? null;

    forgetConversationReads();

    return result;
  }

  public async listSubjectConversations(
    userId: number,
    subject: ConversationSubject,
    limit: number,
  ): Promise<ListPage<Record<string, unknown>>> {
    const rows = await this.database
      .select(conversationColumns)
      .from(conversationTable)
      .where(
        and(
          eq(conversationTable.user_id, userId),
          eq(conversationTable.subject_type, subject.type),
          eq(conversationTable.subject_id, subject.id),
          sql`COALESCE(${conversationTable.is_archived}, 0) = 0`,
        ),
      )
      .orderBy(
        desc(sql`COALESCE(${conversationTable.updated_at}, ${conversationTable.created_at})`),
        desc(conversationTable.id),
      )
      .limit(limit + 1);

    return toListPage(rows, limit, conversationRowId);
  }

  public async getConversation(conversationId: string): Promise<Record<string, unknown> | null> {
    const conversation = await readConversationOnce(conversationId, () =>
      this.loadConversation(conversationId),
    );

    return conversation ? { ...conversation } : null;
  }

  private async loadConversation(conversationId: string): Promise<Record<string, unknown> | null> {
    const conversation = await this.database
      .select({
        ...conversationColumns,
        model_id: this.effectiveModelId(),
        has_threads: sql<number>`(${this.isThreadOf(eq(related.id, conversationTable.parent_conversation_id))} OR ${this.isThreadOf(eq(related.parent_conversation_id, conversationTable.id))})`,
      })
      .from(conversationTable)
      .where(eq(conversationTable.id, conversationId))
      .get();

    return conversation ? { ...conversation, has_threads: conversation.has_threads === 1 } : null;
  }

  private effectiveModelId(): SQL<string | null> {
    return sql`COALESCE(${conversationTable.model_id}, ${this.database
      .select({ model: message.model })
      .from(message)
      .where(
        and(
          eq(message.conversation_id, conversationTable.id),
          eq(message.role, "assistant"),
          isNotNull(message.model),
        ),
      )
      .orderBy(desc(message.created_at), desc(message.id))
      .limit(1)})`;
  }

  private isThreadOf(relation: SQL): SQL {
    return exists(
      this.database
        .select({ found: sql`1` })
        .from(related)
        .where(
          and(
            relation,
            ne(related.id, conversationTable.id),
            sql`+${related.project_id} IS ${conversationTable.project_id}`,
            or(
              isNotNull(conversationTable.project_id),
              eq(related.user_id, conversationTable.user_id),
            ),
          ),
        ),
    );
  }

  public async listConversationThreads(
    conversationId: string,
    userId: number,
    projectId: string | null,
    limit: number,
  ): Promise<Array<Omit<ConversationThread, "is_archived"> & { is_archived: number }>> {
    return this.database.all(sql`WITH RECURSIVE scoped AS (
         SELECT id, parent_conversation_id FROM conversation
         WHERE +project_id IS ${projectId} AND (${projectId} IS NOT NULL OR user_id = ${userId})
           AND type IN ${LISTED_CONVERSATION_TYPES}
           AND NOT EXISTS (
             SELECT 1 FROM teammate_context tc
             WHERE tc.home_conversation_id = conversation.id AND tc.actor_user_id != ${userId}
           )
       ), family(id, parent_conversation_id) AS (
         SELECT id, parent_conversation_id FROM scoped WHERE id = ${conversationId}
         UNION
         SELECT c.id, c.parent_conversation_id FROM scoped c JOIN family f ON c.id = f.parent_conversation_id
         UNION
         SELECT c.id, c.parent_conversation_id FROM scoped c JOIN family f ON c.parent_conversation_id = f.id
         LIMIT ${limit}
       )
       SELECT c.id, c.title, c.parent_conversation_id, c.created_at, c.is_archived
       FROM conversation c JOIN family f ON c.id = f.id
       ORDER BY c.created_at ASC, c.id ASC`);
  }

  public async getConversationByShareId(shareId: string): Promise<Record<string, unknown> | null> {
    return (
      (await this.database
        .select(conversationColumns)
        .from(conversationTable)
        .where(eq(conversationTable.share_id, shareId))
        .get()) ?? null
    );
  }

  private isNotTeammateThread(): SQL | undefined {
    const engagedRun = or(
      eq(conversationRun.trigger, "user"),
      inArray(conversationRun.status, ["awaiting_input", "awaiting_approval", "awaiting_takeover"]),
    );
    const runWhere = (condition: SQL | undefined) =>
      this.database
        .select({ found: sql`1` })
        .from(conversationRun)
        .where(and(eq(conversationRun.conversation_id, conversationTable.id), condition));

    return and(
      notExists(
        this.database
          .select({ found: sql`1` })
          .from(teammateContext)
          .where(eq(teammateContext.home_conversation_id, conversationTable.id)),
      ),
      notExists(
        this.database
          .select({ found: sql`1` })
          .from(teammateGroupMember)
          .where(eq(teammateGroupMember.conversation_id, conversationTable.id)),
      ),
      or(
        notExists(
          runWhere(
            sql`json_extract(${conversationRun.resolved_configuration_json}, '$.invocation.source') = 'routine'`,
          ),
        ),
        exists(runWhere(engagedRun)),
      ),
    );
  }

  private matchesFilter(
    userId: number,
    options: Omit<PersonalConversationFilter, "archiveFilter">,
  ): SQL | undefined {
    const { query, updatedAfter, teammateThreads = "include" } = options;
    const trimmedQuery = query?.trim();

    return and(
      ownPersonalConversation(userId),
      inArray(conversationTable.type, LISTED_CONVERSATION_TYPES),
      teammateThreads === "exclude" ? this.isNotTeammateThread() : undefined,
      updatedAfter
        ? sql`datetime(COALESCE(${conversationTable.updated_at},
          ${conversationTable.last_message_at},
          ${conversationTable.created_at})) >= datetime(${updatedAfter})`
        : undefined,
      trimmedQuery
        ? sql`${conversationTable.title} LIKE ${`%${escapeSqlLikePattern(trimmedQuery)}%`} ESCAPE '\\'`
        : undefined,
    );
  }

  public async listUserConversations(
    userId: number,
    options: ListUserConversationsOptions = {},
  ): Promise<ListPage<Record<string, unknown>>> {
    const { limit = 25, after, sortBy = "updated", archiveFilter = "active" } = options;
    const isPinned = sql<number>`COALESCE(${userResourceState.is_pinned}, 0)`;
    const sortKey = (table: typeof conversationTable | typeof cursor) =>
      sortBy === "created"
        ? sql`${table.created_at}`
        : sql`COALESCE(${table.updated_at}, ${table.created_at})`;
    const cursorPosition = this.database
      .select({
        isPinned: sql`COALESCE(${cursorState.is_pinned}, 0)`,
        sortKey: sortKey(cursor),
        id: cursor.id,
      })
      .from(cursor)
      .leftJoin(
        cursorState,
        and(eq(cursorState.conversation_id, cursor.id), eq(cursorState.user_id, userId)),
      )
      .where(eq(cursor.id, after ?? ""));
    const conversations = this.database
      .select({
        ...conversationColumns,
        model_id: this.effectiveModelId(),
        is_pinned: isPinned,
        is_unread: sql<number>`COALESCE(${userResourceState.is_unread}, 0)`,
        snoozed_until: userResourceState.snoozed_until,
        snoozed_next_response_at: userResourceState.snoozed_next_response_at,
        next_response_arrived: nextResponseArrived(this.database),
        group: sql<string | null>`${this.database
          .select({
            reference: collectionReference,
          })
          .from(resourceCollection)
          .where(
            and(
              eq(resourceCollection.collection_type, "conversation"),
              eq(resourceCollection.id, conversationTable.group_id),
              eq(resourceCollection.owner_user_id, conversationTable.user_id),
            ),
          )}`,
      })
      .from(conversationTable)
      .leftJoin(
        userResourceState,
        and(
          eq(userResourceState.conversation_id, conversationTable.id),
          eq(userResourceState.user_id, userId),
        ),
      )
      .where(
        and(
          this.matchesFilter(userId, options),
          not(isSnoozed(this.database)),
          archiveFilter === "all"
            ? undefined
            : eq(conversationTable.is_archived, archiveFilter === "archived"),
          after && sortBy !== "title"
            ? precedes(
                [isPinned, sortKey(conversationTable), conversationTable.id],
                sql`${cursorPosition}`,
              )
            : undefined,
        ),
      )
      .orderBy(desc(isPinned), desc(sortKey(conversationTable)), desc(conversationTable.id));
    const rows: Record<string, unknown>[] = await (sortBy === "title"
      ? conversations
      : conversations.limit(limit + 1));

    if (sortBy !== "title") {
      return toListPage(rows, limit, conversationRowId);
    }

    const sorted = sortCopy(
      sortCopy(rows, (left, right) => {
        const leftTitle = typeof left.title === "string" ? left.title : "New conversation";
        const rightTitle = typeof right.title === "string" ? right.title : "New conversation";

        return (
          compareNaturalText(leftTitle, rightTitle) ||
          compareNaturalText(conversationRowId(right), conversationRowId(left))
        );
      }),
      (left, right) => Number(Boolean(right.is_pinned)) - Number(Boolean(left.is_pinned)),
    );
    const start = after ? sorted.findIndex((row) => conversationRowId(row) === after) + 1 : 0;

    return toListPage(sorted.slice(start, start + limit + 1), limit, conversationRowId);
  }

  public async setPersonalConversationsArchived(
    userId: number,
    options: SetConversationsArchivedOptions,
  ): Promise<number> {
    const { archived, ...filter } = options;
    const result = await this.database
      .update(conversationTable)
      .set({ is_archived: archived })
      .where(and(this.matchesFilter(userId, filter), eq(conversationTable.is_archived, !archived)));

    forgetConversationReads();

    return result.meta.changes;
  }

  public async updateConversation(
    conversationId: string,
    changes: ConversationChanges,
  ): Promise<D1Result | null> {
    if (!hasDefinedValue(changes)) {
      return null;
    }

    const result = await this.database
      .update(conversationTable)
      .set(changes)
      .where(eq(conversationTable.id, conversationId));

    forgetConversationReads();

    return result;
  }

  public async assignBriefDocument(conversationId: string, documentId: string): Promise<boolean> {
    const result = await this.database
      .update(conversationTable)
      .set({ brief_document_id: documentId })
      .where(
        and(eq(conversationTable.id, conversationId), isNull(conversationTable.brief_document_id)),
      );

    forgetConversationReads();

    return result.meta.changes > 0;
  }

  public async deleteConversation(conversationId: string): Promise<void> {
    await this.database.delete(message).where(eq(message.conversation_id, conversationId));
    await this.database.delete(conversationTable).where(eq(conversationTable.id, conversationId));
    forgetConversationReads();
  }

  public async deleteAllPersonalConversations(userId: number): Promise<void> {
    const ownConversations = this.database
      .select({ id: conversationTable.id })
      .from(conversationTable)
      .where(ownPersonalConversation(userId));

    await this.database.batch([
      this.database
        .update(conversationTable)
        .set({
          parent_conversation_id: null,
          parent_message_id: null,
          updated_at: keepValue(conversationTable.updated_at),
        })
        .where(inArray(conversationTable.parent_conversation_id, ownConversations)),
      this.database
        .delete(trainingExamples)
        .where(inArray(trainingExamples.conversation_id, ownConversations)),
      this.database.delete(message).where(inArray(message.conversation_id, ownConversations)),
      this.database.delete(conversationTable).where(ownPersonalConversation(userId)),
    ]);

    forgetConversationReads();
  }

  public async searchAccessibleConversations(
    userId: number,
    query: string,
    limit: number,
  ): Promise<GlobalConversationSearchRow[]> {
    const trimmedQuery = query.trim();
    const searchTerm = `%${escapeSqlLikePattern(trimmedQuery)}%`;

    return this.database
      .select({
        id: conversationTable.id,
        title: conversationTable.title,
        updated_at: conversationTable.updated_at,
        project_id: conversationTable.project_id,
        type: conversationTable.type,
        parent_conversation_id: conversationTable.parent_conversation_id,
        parent_title: parent.title,
        project_name: project.name,
        workspace_id: workspace.id,
        workspace_name: workspace.name,
        is_pinned: sql<number>`COALESCE(${userResourceState.is_pinned}, 0)`,
        is_unread: sql<number>`COALESCE(${userResourceState.is_unread}, 0)`,
        snoozed_until: userResourceState.snoozed_until,
        snoozed_next_response_at: userResourceState.snoozed_next_response_at,
        next_response_arrived: nextResponseArrived(this.database),
        group: sql<GlobalConversationSearchRow["group"]>`${this.database
          .select({
            reference: collectionReference,
          })
          .from(resourceCollection)
          .where(
            and(
              eq(resourceCollection.collection_type, "conversation"),
              eq(resourceCollection.id, conversationTable.group_id),
              or(
                eq(resourceCollection.project_id, conversationTable.project_id),
                eq(resourceCollection.owner_user_id, userId),
              ),
            ),
          )}`,
      })
      .from(conversationTable)
      .leftJoin(
        project,
        and(eq(project.id, conversationTable.project_id), isNull(project.archived_at)),
      )
      .leftJoin(workspace, eq(workspace.id, project.workspace_id))
      .leftJoin(parent, eq(parent.id, conversationTable.parent_conversation_id))
      .leftJoin(
        userResourceState,
        and(
          eq(userResourceState.conversation_id, conversationTable.id),
          eq(userResourceState.user_id, userId),
        ),
      )
      .where(
        and(
          eq(conversationTable.is_archived, false),
          inArray(conversationTable.type, SEARCHABLE_CONVERSATION_TYPES),
          or(
            and(isNull(conversationTable.project_id), eq(conversationTable.user_id, userId)),
            and(
              isNotNull(conversationTable.project_id),
              isNotNull(project.id),
              exists(
                this.database
                  .select({ found: sql`1` })
                  .from(resourceGrant)
                  .where(
                    and(
                      eq(resourceGrant.kind, "membership"),
                      eq(resourceGrant.workspace_id, project.workspace_id),
                      eq(resourceGrant.user_id, userId),
                    ),
                  ),
              ),
            ),
          ),
          notExists(
            this.database
              .select({ found: sql`1` })
              .from(teammateContext)
              .where(
                and(
                  eq(teammateContext.home_conversation_id, conversationTable.id),
                  ne(teammateContext.actor_user_id, userId),
                ),
              ),
          ),
          or(
            sql`${trimmedQuery} = ''`,
            sql`${conversationTable.title} LIKE ${searchTerm} ESCAPE '\\'`,
            exists(
              this.database
                .select({ found: sql`1` })
                .from(resourceCollection)
                .where(
                  and(
                    eq(resourceCollection.collection_type, "conversation"),
                    eq(resourceCollection.id, conversationTable.group_id),
                    or(
                      eq(resourceCollection.project_id, conversationTable.project_id),
                      eq(resourceCollection.owner_user_id, userId),
                    ),
                    sql`${resourceCollection.title} LIKE ${searchTerm} ESCAPE '\\'`,
                  ),
                ),
            ),
          ),
        ),
      )
      .orderBy(
        desc(sql`COALESCE(${userResourceState.is_pinned}, 0)`),
        desc(sql`COALESCE(${conversationTable.updated_at}, ${conversationTable.created_at})`),
        desc(conversationTable.id),
      )
      .limit(limit);
  }
}

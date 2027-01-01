import type { ConversationGroup, ConversationSnooze } from "@ngriffin_uk/polychat-schemas";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { type SQL, and, asc, eq, exists, getTableColumns, sql } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import {
  conversation,
  resourceCollection,
  userResourceState,
} from "~/infrastructure/database/schema";
import {
  excluded,
  keepValue,
  requiredColumn,
  typedColumn,
  currentTimestamp,
} from "~/infrastructure/database/sql";
import { forgetConversationReads } from "~/modules/conversations/infrastructure/conversation-read-window";
import { nextResponseArrived } from "~/modules/conversations/infrastructure/conversation-snooze";

const conversationUserStateColumns = {
  ...getTableColumns(userResourceState),
  conversation_id: requiredColumn(userResourceState.conversation_id),
  revision: requiredColumn(userResourceState.revision),
  is_pinned: typedColumn<ConversationUserStateRow["is_pinned"]>(userResourceState.is_pinned),
  is_unread: typedColumn<ConversationUserStateRow["is_unread"]>(userResourceState.is_unread),
};

const conversationGroupColumns = {
  ...getTableColumns(resourceCollection),
  name: resourceCollection.title,
  normalised_name: requiredColumn(resourceCollection.normalised_name),
};

const isConversationGroup = eq(resourceCollection.collection_type, "conversation");

interface ConversationGroupOwner {
  userId: number;
  projectId: string | null;
}

function belongsTo(owner: ConversationGroupOwner): SQL {
  return owner.projectId
    ? eq(resourceCollection.project_id, owner.projectId)
    : eq(resourceCollection.owner_user_id, owner.userId);
}

export interface ConversationUserStateRow {
  conversation_id: string;
  user_id: number;
  is_pinned: number;
  is_unread: number;
  snoozed_until: string | null;
  snoozed_next_response_at: string | null;
  revision: number;
  updated_at: string | null;
  next_response_arrived: number;
}

export interface ConversationGroupRow {
  id: string;
  owner_user_id: number | null;
  project_id: string | null;
  name: string;
  normalised_name: string;
  created_by_user_id: number;
  created_at: string;
}

function formatGroup(row: ConversationGroupRow): ConversationGroup {
  return {
    id: row.id,
    name: row.name,
    scope: row.project_id ? { kind: "project", projectId: row.project_id } : { kind: "personal" },
  };
}

export class ConversationOrganisationRepository extends BaseRepository {
  async getState(conversationId: string, userId: number): Promise<ConversationUserStateRow | null> {
    return (
      (await this.database
        .select({
          ...conversationUserStateColumns,
          next_response_arrived: nextResponseArrived(
            this.database,
            userResourceState.conversation_id,
          ),
        })
        .from(userResourceState)
        .where(
          and(
            eq(userResourceState.conversation_id, conversationId),
            eq(userResourceState.user_id, userId),
          ),
        )
        .get()) ?? null
    );
  }

  async putState(params: {
    conversationId: string;
    userId: number;
    expectedRevision: number;
    isPinned: boolean;
    isUnread: boolean;
    snooze: ConversationSnooze | null;
    updatedAt: string;
  }): Promise<ConversationUserStateRow | null> {
    const snoozedUntil = params.snooze?.kind === "until" ? params.snooze.until : null;
    const snoozedNextResponseAt = params.snooze?.kind === "next_response" ? params.updatedAt : null;

    return (
      (await this.database
        .insert(userResourceState)
        .values({
          resource_type: "conversation",
          conversation_id: params.conversationId,
          user_id: params.userId,
          is_pinned: params.isPinned,
          is_unread: params.isUnread,
          snoozed_until: snoozedUntil,
          snoozed_next_response_at: snoozedNextResponseAt,
          revision: 1,
          updated_at: params.updatedAt,
        })
        .onConflictDoUpdate({
          target: [userResourceState.conversation_id, userResourceState.user_id],
          targetWhere: sql`conversation_id IS NOT NULL`,
          set: {
            is_pinned: excluded(userResourceState.is_pinned),
            is_unread: excluded(userResourceState.is_unread),
            snoozed_until: excluded(userResourceState.snoozed_until),
            snoozed_next_response_at: excluded(userResourceState.snoozed_next_response_at),
            revision: sql`${userResourceState.revision} + 1`,
            updated_at: excluded(userResourceState.updated_at),
          },
          setWhere: eq(userResourceState.revision, params.expectedRevision),
        })
        .returning({ ...conversationUserStateColumns, next_response_arrived: sql<number>`0` })
        .get()) ?? null
    );
  }

  async listGroups(userId: number, projectId: string | null): Promise<ConversationGroup[]> {
    const rows = await this.database
      .select(conversationGroupColumns)
      .from(resourceCollection)
      .where(and(isConversationGroup, belongsTo({ userId, projectId })))
      .orderBy(asc(resourceCollection.normalised_name), asc(resourceCollection.id));

    return rows.map(formatGroup);
  }

  async getConversationGroup(
    conversationId: string,
    userId: number,
    projectId: string | null,
  ): Promise<ConversationGroup | null> {
    const row = await this.database
      .select(conversationGroupColumns)
      .from(resourceCollection)
      .innerJoin(conversation, eq(conversation.group_id, resourceCollection.id))
      .where(
        and(
          isConversationGroup,
          eq(conversation.id, conversationId),
          belongsTo({ userId, projectId }),
        ),
      )
      .get();

    return row ? formatGroup(row) : null;
  }

  async getGroup(groupId: string): Promise<ConversationGroupRow | null> {
    return (
      (await this.database
        .select(conversationGroupColumns)
        .from(resourceCollection)
        .where(and(isConversationGroup, eq(resourceCollection.id, groupId)))
        .get()) ?? null
    );
  }

  async findGroupByName(
    params: ConversationGroupOwner & { normalisedName: string },
  ): Promise<ConversationGroupRow | null> {
    const group = await this.database
      .select(conversationGroupColumns)
      .from(resourceCollection)
      .where(
        and(
          isConversationGroup,
          belongsTo(params),
          eq(resourceCollection.normalised_name, params.normalisedName),
        ),
      )
      .get();

    return group ?? null;
  }

  async createGroup(params: {
    userId: number;
    projectId: string | null;
    name: string;
  }): Promise<ConversationGroup> {
    const row = await this.database
      .insert(resourceCollection)
      .values({
        collection_type: "conversation",
        id: generateId(),
        owner_user_id: params.projectId ? null : params.userId,
        project_id: params.projectId,
        title: params.name,
        normalised_name: params.name.toLowerCase(),
        created_by_user_id: params.userId,
      })
      .onConflictDoNothing()
      .returning(conversationGroupColumns)
      .get();

    if (!row) {
      throw new AssistantError(
        "A notebook with this name already exists",
        ErrorType.CONFLICT_ERROR,
        409,
      );
    }

    return formatGroup(row);
  }

  async deleteGroup(groupId: string): Promise<void> {
    await this.database.batch([
      this.database
        .update(conversation)
        .set({
          group_id: null,
          group_assigned_by_user_id: null,
          group_assigned_at: null,
          updated_at: keepValue(conversation.updated_at),
        })
        .where(eq(conversation.group_id, groupId)),
      this.database
        .delete(resourceCollection)
        .where(and(isConversationGroup, eq(resourceCollection.id, groupId))),
    ]);

    forgetConversationReads();
  }

  async setConversationGroup(params: {
    conversationId: string;
    groupId: string | null;
    userId: number;
  }): Promise<void> {
    await this.database
      .update(conversation)
      .set({
        group_id: params.groupId,
        group_assigned_by_user_id: params.groupId ? params.userId : null,
        group_assigned_at: params.groupId ? currentTimestamp : null,
        updated_at: keepValue(conversation.updated_at),
      })
      .where(
        and(
          eq(conversation.id, params.conversationId),
          params.groupId
            ? exists(
                this.database
                  .select({ found: sql`1` })
                  .from(resourceCollection)
                  .where(and(eq(resourceCollection.id, params.groupId), isConversationGroup)),
              )
            : undefined,
        ),
      );

    forgetConversationReads();
  }
}

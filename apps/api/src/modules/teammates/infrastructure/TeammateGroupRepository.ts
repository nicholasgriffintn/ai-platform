import { and, asc, desc, eq, sql } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import {
  conversation,
  teammateGroupMember,
  userResourceState,
} from "~/infrastructure/database/schema";

export interface TeammateGroupRecord {
  conversationId: string;
  name: string;
  teammateIds: string[];
  projectId: string | null;
  createdAt: string;
  lastActivityAt: string;
  unread: boolean;
}

interface TeammateGroupMemberJoin {
  conversation_id: string;
  teammate_id: string;
  title: string | null;
  project_id: string | null;
  created_at: string;
  last_activity_at: string;
  is_unread: number;
}

function groupRows(rows: readonly TeammateGroupMemberJoin[]): TeammateGroupRecord[] {
  const groups = new Map<string, TeammateGroupRecord>();

  for (const row of rows) {
    const group = groups.get(row.conversation_id) ?? {
      conversationId: row.conversation_id,
      name: row.title ?? "Group",
      teammateIds: [],
      projectId: row.project_id,
      createdAt: row.created_at,
      lastActivityAt: row.last_activity_at,
      unread: row.is_unread === 1,
    };

    groups.set(row.conversation_id, {
      ...group,
      teammateIds: [...group.teammateIds, row.teammate_id],
    });
  }

  return [...groups.values()];
}

const memberColumns = {
  conversation_id: teammateGroupMember.conversation_id,
  teammate_id: teammateGroupMember.teammate_id,
  title: conversation.title,
  project_id: conversation.project_id,
  created_at: teammateGroupMember.created_at,
  last_activity_at: sql<string>`COALESCE(${conversation.last_message_at},
    ${conversation.updated_at}, ${conversation.created_at})`,
  is_unread: sql<number>`COALESCE(${userResourceState.is_unread}, 0)`,
};

export class TeammateGroupRepository extends BaseRepository {
  async addMembers(params: {
    conversationId: string;
    teammateIds: readonly string[];
    addedBy: number;
  }): Promise<void> {
    await this.executeStatements(
      params.teammateIds.map((teammateId, position) =>
        this.database.insert(teammateGroupMember).values({
          conversation_id: params.conversationId,
          teammate_id: teammateId,
          position,
          added_by: params.addedBy,
        }),
      ),
    );
  }

  async listForUser(userId: number): Promise<TeammateGroupRecord[]> {
    const rows = await this.selectMembers()
      .where(
        and(eq(conversation.user_id, userId), sql`COALESCE(${conversation.is_archived}, 0) = 0`),
      )
      .orderBy(desc(conversation.updated_at), asc(teammateGroupMember.position));

    return groupRows(rows);
  }

  async getByConversationId(conversationId: string): Promise<TeammateGroupRecord | null> {
    const rows = await this.selectMembers()
      .where(eq(teammateGroupMember.conversation_id, conversationId))
      .orderBy(asc(teammateGroupMember.position));

    return groupRows(rows)[0] ?? null;
  }

  private selectMembers() {
    return this.database
      .select(memberColumns)
      .from(teammateGroupMember)
      .innerJoin(conversation, eq(conversation.id, teammateGroupMember.conversation_id))
      .leftJoin(
        userResourceState,
        and(
          eq(userResourceState.conversation_id, conversation.id),
          eq(userResourceState.user_id, conversation.user_id),
        ),
      );
  }
}

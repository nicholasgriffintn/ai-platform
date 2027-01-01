import type { ConversationHandle } from "@ngriffin_uk/polychat-schemas";
import { and, desc, eq, exists, getTableColumns, gt, isNull, or, sql } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { conversation, resourceGrant } from "~/infrastructure/database/schema";
import { keepValue, requiredColumn } from "~/infrastructure/database/sql";
import { formatConversationHandle } from "~/modules/conversations/application/conversation-handles";
import type { IEnv } from "~/types";

const conversationHandleColumns = {
  ...getTableColumns(resourceGrant),
  conversation_id: requiredColumn(resourceGrant.conversation_id),
  delegation_id: requiredColumn(resourceGrant.delegation_id),
  granted_by: requiredColumn(resourceGrant.granted_by),
};

export class ConversationHandleRepository extends BaseRepository<Pick<IEnv, "DB">> {
  async listForUser(userId: number): Promise<ConversationHandle[]> {
    const rows = await this.database
      .select({ ...conversationHandleColumns, granted_at: resourceGrant.created_at })
      .from(resourceGrant)
      .innerJoin(conversation, eq(conversation.id, resourceGrant.conversation_id))
      .where(
        and(
          eq(resourceGrant.kind, "conversation"),
          eq(conversation.user_id, userId),
          isNull(resourceGrant.revoked_at),
        ),
      )
      .orderBy(desc(resourceGrant.created_at), desc(resourceGrant.id));

    return rows.map(formatConversationHandle);
  }

  async createSpawnHandle(input: {
    id: string;
    conversationId: string;
    delegationId: string;
    grantedAt: string;
    expiresAt: string | null;
  }): Promise<ConversationHandle> {
    const row = await this.database
      .insert(resourceGrant)
      .values({
        kind: "conversation",
        id: input.id,
        conversation_id: input.conversationId,
        delegation_id: input.delegationId,
        granted_by: "spawn",
        created_at: input.grantedAt,
        expires_at: input.expiresAt,
      })
      .returning({ ...conversationHandleColumns, granted_at: resourceGrant.created_at })
      .get();

    if (!row) {
      throw new Error("Failed to create conversation handle");
    }

    return formatConversationHandle(row);
  }

  async getUsableHandle(
    id: string,
    delegationId: string,
    now: string,
  ): Promise<ConversationHandle | null> {
    const row = await this.database
      .select({ ...conversationHandleColumns, granted_at: resourceGrant.created_at })
      .from(resourceGrant)
      .where(
        and(
          eq(resourceGrant.kind, "conversation"),
          eq(resourceGrant.id, id),
          eq(resourceGrant.delegation_id, delegationId),
          isNull(resourceGrant.revoked_at),
          or(isNull(resourceGrant.expires_at), gt(resourceGrant.expires_at, now)),
        ),
      )
      .get();

    return row ? formatConversationHandle(row) : null;
  }

  async revoke(
    id: string,
    delegationId: string,
    revokedAt: string,
  ): Promise<ConversationHandle | null> {
    const row = await this.database
      .update(resourceGrant)
      .set({ revoked_at: revokedAt, updated_at: keepValue(resourceGrant.updated_at) })
      .where(
        and(
          eq(resourceGrant.kind, "conversation"),
          eq(resourceGrant.id, id),
          eq(resourceGrant.delegation_id, delegationId),
          isNull(resourceGrant.revoked_at),
        ),
      )
      .returning({ ...conversationHandleColumns, granted_at: resourceGrant.created_at })
      .get();

    return row ? formatConversationHandle(row) : null;
  }

  async revokeForUser(
    id: string,
    userId: number,
    revokedAt: string,
  ): Promise<ConversationHandle | null> {
    const row = await this.database
      .update(resourceGrant)
      .set({ revoked_at: revokedAt, updated_at: keepValue(resourceGrant.updated_at) })
      .where(
        and(
          eq(resourceGrant.kind, "conversation"),
          eq(resourceGrant.id, id),
          isNull(resourceGrant.revoked_at),
          exists(
            this.database
              .select({ found: sql`1` })
              .from(conversation)
              .where(
                and(
                  eq(conversation.id, resourceGrant.conversation_id),
                  eq(conversation.user_id, userId),
                ),
              ),
          ),
        ),
      )
      .returning({ ...conversationHandleColumns, granted_at: resourceGrant.created_at })
      .get();

    return row ? formatConversationHandle(row) : null;
  }
}

import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { and, eq, sql, desc } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { conversation, message, userResourceState } from "~/infrastructure/database/schema";
import {
  currentTimestamp,
  excluded,
  keepValue,
  requiredColumn,
  precedes,
} from "~/infrastructure/database/sql";

export interface SavedItemRow {
  user_id: number;
  conversation_id: string;
  message_id: string;
  note: string | null;
  saved_at: string;
  conversation_title: string | null;
  message_content: unknown;
}

export interface ListSavedItemsOptions {
  limit: number;
  after?: string;
  conversationId?: string;
}

const savedItemColumns = {
  user_id: userResourceState.user_id,
  conversation_id: requiredColumn(userResourceState.saved_conversation_id),
  message_id: requiredColumn(userResourceState.message_id),
  note: userResourceState.note,
  saved_at: requiredColumn(userResourceState.saved_at),
  conversation_title: conversation.title,
  message_content: message.content,
};

const isSavedMessage = eq(userResourceState.resource_type, "message");

export class SavedItemRepository extends BaseRepository {
  public async save(input: {
    userId: number;
    conversationId: string;
    messageId: string;
    note?: string | null;
  }): Promise<void> {
    await this.database
      .insert(userResourceState)
      .values({
        resource_type: "message",
        id: generateId(),
        user_id: input.userId,
        saved_conversation_id: input.conversationId,
        message_id: input.messageId,
        note: input.note ?? null,
      })
      .onConflictDoUpdate({
        target: [userResourceState.user_id, userResourceState.message_id],
        targetWhere: sql`message_id IS NOT NULL`,
        set: {
          note: excluded(userResourceState.note),
          saved_at: currentTimestamp,
          updated_at: keepValue(userResourceState.updated_at),
        },
      });
  }

  public async belongsToConversation(messageId: string, conversationId: string): Promise<boolean> {
    const rows = await this.database
      .select({ id: message.id })
      .from(message)
      .where(and(eq(message.id, messageId), eq(message.conversation_id, conversationId)))
      .limit(1);

    return rows.length > 0;
  }

  public async unsave(userId: number, messageId: string): Promise<void> {
    await this.database
      .delete(userResourceState)
      .where(
        and(eq(userResourceState.user_id, userId), eq(userResourceState.message_id, messageId)),
      );
  }

  private savedItems() {
    return this.database
      .select(savedItemColumns)
      .from(userResourceState)
      .leftJoin(conversation, eq(conversation.id, userResourceState.saved_conversation_id))
      .leftJoin(
        message,
        and(
          eq(message.id, userResourceState.message_id),
          eq(message.conversation_id, userResourceState.saved_conversation_id),
        ),
      );
  }

  public async find(userId: number, messageId: string): Promise<SavedItemRow | null> {
    const row = await this.savedItems()
      .where(
        and(
          isSavedMessage,
          eq(userResourceState.user_id, userId),
          eq(userResourceState.message_id, messageId),
        ),
      )
      .get();

    return row ?? null;
  }

  public async list(userId: number, options: ListSavedItemsOptions): Promise<SavedItemRow[]> {
    const cursor = options.after
      ? precedes(
          [userResourceState.saved_at, userResourceState.message_id],
          this.database
            .select({
              saved_at: userResourceState.saved_at,
              message_id: userResourceState.message_id,
            })
            .from(userResourceState)
            .where(
              and(
                isSavedMessage,
                eq(userResourceState.user_id, userId),
                eq(userResourceState.message_id, options.after),
              ),
            ),
        )
      : undefined;

    return this.savedItems()
      .where(
        and(
          isSavedMessage,
          eq(userResourceState.user_id, userId),
          options.conversationId
            ? eq(userResourceState.saved_conversation_id, options.conversationId)
            : undefined,
          cursor,
        ),
      )
      .orderBy(desc(userResourceState.saved_at), desc(userResourceState.message_id))
      .limit(options.limit + 1);
  }
}

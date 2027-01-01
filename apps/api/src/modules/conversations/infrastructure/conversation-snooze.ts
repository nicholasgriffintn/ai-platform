import { and, eq, exists, isNotNull, not, or, type SQL, sql } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

import type { DatabaseClient } from "~/infrastructure/database/client";
import { conversation, message, userResourceState } from "~/infrastructure/database/schema";

export function nextResponseArrived(
  database: DatabaseClient,
  conversationId: SQLiteColumn = conversation.id,
): SQL<number> {
  return sql<number>`${exists(
    database
      .select({ found: sql`1` })
      .from(message)
      .where(
        and(
          eq(message.conversation_id, conversationId),
          eq(message.role, "assistant"),
          isNotNull(userResourceState.snoozed_next_response_at),
          sql`julianday(${message.created_at}) > julianday(${userResourceState.snoozed_next_response_at})`,
        ),
      ),
  )}`;
}

export function isSnoozed(database: DatabaseClient): SQL {
  return sql`(${or(
    sql`COALESCE(datetime(${userResourceState.snoozed_until}) > datetime('now'), 0)`,
    and(isNotNull(userResourceState.snoozed_next_response_at), not(nextResponseArrived(database))),
  )})`;
}

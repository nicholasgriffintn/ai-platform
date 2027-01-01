import {
  CHAT_RUN_EVENT_PROTOCOL_VERSION,
  CHAT_RUN_EVENT_RETENTION_LIMIT,
} from "@ngriffin_uk/polychat-schemas";
import { and, eq, gt, type SQL, sql } from "drizzle-orm";

import type { DatabaseClient } from "~/infrastructure/database/client";
import { conversationRun, conversationRunEvent } from "~/infrastructure/database/schema";
import { isSame } from "~/infrastructure/database/sql";

export interface RunEventWrite {
  id: string;
  runId: string;
  type: string;
  occurredAt: string;
  data: Record<string, unknown>;
  expectedAttempt?: number;
}

function isEventRun(event: RunEventWrite): SQL | undefined {
  return and(
    eq(conversationRun.id, event.runId),
    event.expectedAttempt === undefined
      ? undefined
      : eq(conversationRun.attempt, event.expectedAttempt),
  );
}

function insertRunEvent(
  database: DatabaseClient,
  event: RunEventWrite,
  condition: SQL | undefined,
  onConflict: SQL = sql``,
) {
  return database.run(sql`INSERT INTO conversation_run_event (
      id, run_id, sequence, protocol_version, attempt, type, occurred_at, data
    )
    SELECT ${event.id}, ${conversationRun.id}, ${conversationRun.event_sequence}, ${CHAT_RUN_EVENT_PROTOCOL_VERSION},
      ${conversationRun.attempt}, ${event.type}, ${event.occurredAt}, ${JSON.stringify(event.data)}
    FROM ${conversationRun}
    WHERE ${and(isEventRun(event), gt(conversationRun.event_sequence, 0), condition)}${onConflict}`);
}

export function prepareRunEvent(
  database: DatabaseClient,
  event: RunEventWrite,
  options: { ignoreSequenceConflict?: boolean } = {},
) {
  return insertRunEvent(
    database,
    event,
    undefined,
    options.ignoreSequenceConflict ? sql` ON CONFLICT(run_id, sequence) DO NOTHING` : undefined,
  );
}

export function prepareRetryRunEvent(
  database: DatabaseClient,
  event: RunEventWrite & { expectedAttempt: number },
  retryJson: string | null,
) {
  return insertRunEvent(
    database,
    event,
    and(eq(conversationRun.status, "running"), isSame(conversationRun.retry_json, retryJson)),
  );
}

export function prepareRunEventTrim(database: DatabaseClient, runId: string) {
  return database.delete(conversationRunEvent).where(
    and(
      eq(conversationRunEvent.run_id, runId),
      sql`${conversationRunEvent.sequence} <= (SELECT ${conversationRun.event_sequence} - ${CHAT_RUN_EVENT_RETENTION_LIMIT}
          FROM ${conversationRun} WHERE ${conversationRun.id} = ${runId})`,
    ),
  );
}

export function prepareRunEventAppend(database: DatabaseClient, event: RunEventWrite) {
  return [
    database
      .update(conversationRun)
      .set({ event_sequence: sql`${conversationRun.event_sequence} + 1` })
      .where(isEventRun(event)),
    prepareRunEvent(database, event),
    prepareRunEventTrim(database, event.runId),
  ];
}

import z from "zod/v4";

export const THREAD_LEASE_DURATION_MS = 5 * 60 * 1000;
export const THREAD_LEASE_RENEWAL_INTERVAL_MS = 60 * 1000;

export const threadOperationSchema = z.enum([
  "user_message",
  "compact",
  "edit_messages",
  "human_response",
  "connector_replay",
  "async_result",
  "session_compaction",
  "durable_recovery",
]);

export type ThreadOperation = z.infer<typeof threadOperationSchema>;

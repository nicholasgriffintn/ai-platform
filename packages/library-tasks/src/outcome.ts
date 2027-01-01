export type TaskResultStatus = "success" | "error" | "skipped" | "suspended" | "pending";

export interface TaskResult {
  status: TaskResultStatus;
  message?: string;
  data?: Record<string, unknown>;
  retryAfterSeconds?: number;
}

export const DEFAULT_TASK_MAX_ATTEMPTS = 3;

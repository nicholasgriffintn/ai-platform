import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import type { AdminTaskStep } from "@ngriffin_uk/polychat-schemas";
import { sleep } from "@ngriffin_uk/polychat-utility-core";
import { getErrorMessage } from "@ngriffin_uk/polychat-utility-server/errors";

import type { IEnv } from "~/types";

const logger = getLogger({ prefix: "queue/workflow-history" });
const HISTORY_IDLE_MS = 500;
const MAX_HISTORY_STEPS = 200;

function applyEvent(steps: Map<string, AdminTaskStep>, event: WorkflowInstanceEvent): void {
  if (
    event.type !== "attempt_started" &&
    event.type !== "attempt_completed" &&
    event.type !== "attempt_errored"
  ) {
    return;
  }

  const id = `${event.stepName}:${event.attempt}`;
  const at = new Date(event.timestamp).toISOString();

  if (event.type === "attempt_started") {
    steps.set(id, {
      id,
      step: event.stepName,
      status: "running",
      started_at: at,
      completed_at: null,
      execution_time_ms: null,
      error_message: null,
    });

    return;
  }

  const startedAt = steps.get(id)?.started_at;

  steps.set(id, {
    id,
    step: event.stepName,
    status: event.type === "attempt_completed" ? "completed" : "failed",
    started_at: startedAt ?? at,
    completed_at: at,
    execution_time_ms: startedAt ? event.timestamp - Date.parse(startedAt) : null,
    error_message: event.type === "attempt_errored" ? event.error.message : null,
  });
}

export async function readTaskWorkflowSteps(
  binding: NonNullable<IEnv["TASK_WORKFLOW"]>,
  instanceId: string,
): Promise<AdminTaskStep[]> {
  const steps = new Map<string, AdminTaskStep>();

  try {
    const instance = await binding.get(instanceId);

    using subscription = await instance.subscribe({
      filter: ["attempt_started", "attempt_completed", "attempt_errored"],
    });

    while (true) {
      const next = await Promise.race([
        subscription.next(),
        sleep(HISTORY_IDLE_MS).then(() => null),
      ]);

      if (!next || next.done === true) {
        break;
      }

      applyEvent(steps, next.value);
    }
  } catch (error) {
    logger.warn("Task workflow history could not be read", {
      instanceId,
      error: getErrorMessage(error),
    });
  }

  return [...steps.values()].slice(-MAX_HISTORY_STEPS).reverse();
}

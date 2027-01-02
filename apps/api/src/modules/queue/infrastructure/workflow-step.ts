import { isTaskError } from "@ngriffin_uk/polychat-library-tasks";
import {
  describeSchemaIssues,
  getErrorMessage,
  isConfigurationError,
} from "@ngriffin_uk/polychat-utility-server/errors";
import type { WorkflowStep, WorkflowStepConfig } from "cloudflare:workers";
import { NonRetryableError } from "cloudflare:workflows";
import z from "zod/v4";

import type { TaskStep } from "~/modules/queue/application/types";

const RETRY_DELAY = "10 seconds";
const STEP_TIMEOUT = "1 day";
const PERMANENT_PREFIX = "NonRetryableError: ";

function stepConfig(retries: number): WorkflowStepConfig {
  return {
    retries: { limit: retries, delay: RETRY_DELAY, backoff: "exponential" },
    timeout: STEP_TIMEOUT,
  };
}

function isPermanent(error: unknown): boolean {
  return (
    isConfigurationError(error) ||
    isTaskError(error, "invalid_payload") ||
    isTaskError(error, "ownership_lost")
  );
}

async function stopOnPermanentError<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (isPermanent(error)) {
      throw new NonRetryableError(getErrorMessage(error));
    }

    if (error instanceof z.ZodError) {
      throw new Error(`Data did not match its schema: ${describeSchemaIssues(error)}`, {
        cause: error,
      });
    }

    throw error;
  }
}

async function withOriginalMessage<T>(result: Promise<T>): Promise<T> {
  try {
    return await result;
  } catch (error) {
    const message = getErrorMessage(error);

    if (message.startsWith(PERMANENT_PREFIX)) {
      throw new Error(message.slice(PERMANENT_PREFIX.length), { cause: error });
    }

    throw error;
  }
}

export function workflowTaskStep(step: WorkflowStep): TaskStep {
  return {
    do: (name, { retries }, run) =>
      withOriginalMessage(step.do(name, stepConfig(retries), () => stopOnPermanentError(run))),
    text: (name, { retries }, run) =>
      withOriginalMessage(step.do(name, stepConfig(retries), () => stopOnPermanentError(run))),
    sleep: (name, seconds) => step.sleep(name, `${seconds} seconds`),
  };
}

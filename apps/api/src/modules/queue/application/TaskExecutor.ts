import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { inlineTaskSteps } from "@ngriffin_uk/polychat-ai-workflows";
import {
  busyRetryDelaySeconds,
  isTaskError,
  ownershipLostError,
  DEFAULT_TASK_MAX_ATTEMPTS,
  type TaskHandlerRegistry,
} from "@ngriffin_uk/polychat-library-tasks";
import { generateId, isRecord, readOptionalString } from "@ngriffin_uk/polychat-utility-core";
import { getErrorMessage, toError } from "@ngriffin_uk/polychat-utility-server/errors";

import { evaluateServerFlag, isTaskFlagType, taskFlags } from "~/modules/experiments/application";
import { TaskRepository } from "~/modules/queue/infrastructure/TaskRepository";
import type { IEnv } from "~/types";

import type {
  TaskExecutionContext,
  TaskExecutionFence,
  TaskHandler,
  TaskMessage,
  TaskResult,
  TaskStep,
  TaskStepOutcome,
  TaskSteps,
} from "./types";

const logger = getLogger({ prefix: "services/tasks/executor" });

const BOOKKEEPING_RETRIES = 10;
const DONE: TaskStepOutcome = { status: "done" };

export function describeTaskFailure(result: Pick<TaskResult, "message" | "data">): string {
  const message = result.message || "Unknown error during task execution";
  const detail = isRecord(result.data) ? readOptionalString(result.data.error) : undefined;

  return detail ? `${message}: ${detail}` : message;
}

export class TaskExecutor {
  private env: IEnv;
  private handlers: TaskHandlerRegistry<TaskHandler>;
  private taskRepository: TaskRepository;

  constructor(env: IEnv, handlers: TaskHandlerRegistry<TaskHandler>) {
    this.env = env;
    this.handlers = handlers;
    this.taskRepository = new TaskRepository(env);
  }

  public async run(message: TaskMessage, instanceId: string, step: TaskStep): Promise<void> {
    const scheduledAt = message.scheduled_at ? Date.parse(message.scheduled_at) : Number.NaN;
    const secondsUntilDue = Math.ceil((scheduledAt - Date.now()) / 1000);

    if (secondsUntilDue > 0) {
      await step.sleep("scheduled", secondsUntilDue);
    }

    const admission = await step.do("admit", { retries: BOOKKEEPING_RETRIES }, () =>
      this.admit(message),
    );

    if (admission.status !== "run") {
      return;
    }

    const handler = this.handlers.resolve(message.task_type);

    try {
      if (handler.durable) {
        await this.runDurable(handler, message, instanceId, step);
      } else {
        await this.runAttempts(handler, message, instanceId, step);
      }
    } catch (error) {
      await this.fail(handler, message, instanceId, step, toError(error));

      throw error;
    }
  }

  private async runAttempts(
    handler: TaskHandler,
    message: TaskMessage,
    instanceId: string,
    step: TaskStep,
  ): Promise<void> {
    for (let pollAttempt = 0; ; pollAttempt++) {
      const name = pollAttempt === 0 ? "run" : `run-${pollAttempt}`;
      const outcome = await step.do(name, { retries: this.retries(message) }, () =>
        this.attempt(handler, message, instanceId, pollAttempt),
      );

      if (outcome.status !== "wait") {
        return;
      }

      await step.sleep(`wait-${pollAttempt + 1}`, outcome.seconds);
    }
  }

  private async runDurable(
    handler: TaskHandler,
    message: TaskMessage,
    instanceId: string,
    step: TaskStep,
  ): Promise<void> {
    const ownerToken = instanceId;
    const started = await step.text("start", { retries: BOOKKEEPING_RETRIES }, async () =>
      (await this.taskRepository.beginAttempt({ taskId: message.taskId, instanceId, ownerToken }))
        ? ownerToken
        : "",
    );

    if (!started) {
      logger.info(`Task ${message.taskId} moved on without this run, stopping`);

      return;
    }

    const fence = this.fence(message.taskId, ownerToken);
    const result = await handler.handle(message, this.env, {
      attempt: 1,
      isRetry: false,
      pollAttempt: 0,
      fence,
      steps: this.durableSteps(message, fence, step),
    });

    if (result.status === "error") {
      throw new Error(describeTaskFailure(result));
    }

    await step.text("settle", { retries: BOOKKEEPING_RETRIES }, async () => {
      await this.settle(message.taskId, ownerToken, result);

      return "";
    });
  }

  private durableSteps(message: TaskMessage, fence: TaskExecutionFence, step: TaskStep): TaskSteps {
    const retries = this.retries(message);

    return {
      run: async (name, work) => {
        await step.text(name, { retries }, async () => {
          await fence.assertOwned();
          await work();

          return "";
        });
      },
      value: async (name, schema, work) => {
        const stored = await step.text(name, { retries }, async () => {
          await fence.assertOwned();

          return JSON.stringify((await work()) ?? null);
        });

        return schema.parse(JSON.parse(stored));
      },
      sleep: (name, seconds) => step.sleep(name, seconds),
    };
  }

  private async attempt(
    handler: TaskHandler,
    message: TaskMessage,
    instanceId: string,
    pollAttempt: number,
  ): Promise<TaskStepOutcome> {
    const ownerToken = generateId();
    const task = await this.taskRepository.beginAttempt({
      taskId: message.taskId,
      instanceId,
      ownerToken,
    });

    if (!task) {
      logger.info(`Task ${message.taskId} moved on without this run, stopping`);

      return DONE;
    }

    const attempt = task.attempts ?? 1;
    const execution: TaskExecutionContext = {
      attempt,
      isRetry: attempt > 1,
      pollAttempt,
      fence: this.fence(message.taskId, ownerToken),
      steps: inlineTaskSteps,
    };

    try {
      const result = await handler.handle(message, this.env, execution);

      if (result.status === "error") {
        throw new Error(describeTaskFailure(result));
      }

      await this.settle(message.taskId, ownerToken, result);

      return result.status === "pending"
        ? { status: "wait", seconds: Math.max(1, result.retryAfterSeconds ?? 1) }
        : DONE;
    } catch (error) {
      if (isTaskError(error, "ownership_lost")) {
        logger.info(`Task ${message.taskId} moved on without this run, stopping`);

        return DONE;
      }

      if (isTaskError(error, "lease_busy")) {
        await this.taskRepository.updateOwnedTask(message.taskId, ownerToken, {
          status: "queued",
          attempts: attempt - 1,
        });

        return { status: "wait", seconds: busyRetryDelaySeconds(error) };
      }

      logger.warn(`Task ${message.taskId} failed on attempt ${attempt}`, {
        error: getErrorMessage(error),
      });

      throw error;
    }
  }

  private async fail(
    handler: TaskHandler,
    message: TaskMessage,
    instanceId: string,
    step: TaskStep,
    error: Error,
  ): Promise<void> {
    try {
      await step.text("compensate", { retries: this.retries(message) }, async () => {
        const ownerToken = generateId();

        if (
          handler.onFinalFailure &&
          (await this.taskRepository.takeOwnership({
            taskId: message.taskId,
            instanceId,
            ownerToken,
          }))
        ) {
          await handler.onFinalFailure(message, this.env, error, {
            attempt: 1,
            isRetry: false,
            pollAttempt: 0,
            fence: this.fence(message.taskId, ownerToken),
            steps: inlineTaskSteps,
          });
        }

        return "";
      });
    } catch (compensationError) {
      logger.error(`Task ${message.taskId} could not clean up after failing`, {
        error: getErrorMessage(compensationError),
      });
    }

    await step.text("fail", { retries: BOOKKEEPING_RETRIES }, async () => {
      await this.taskRepository.failStoppedWorkflowTask(message.taskId, instanceId, error.message);

      return "";
    });
    logger.error(`Task ${message.taskId} failed`, { error: error.message });
  }

  private retries(message: TaskMessage): number {
    return Math.max(0, (message.max_attempts ?? DEFAULT_TASK_MAX_ATTEMPTS) - 1);
  }

  private async admit(message: TaskMessage): Promise<TaskStepOutcome> {
    if (
      isTaskFlagType(message.task_type) &&
      !(await evaluateServerFlag(this.env, taskFlags(this.env)[message.task_type]))
    ) {
      await this.taskRepository.updateTask(message.taskId, {
        status: "cancelled",
        completed_at: new Date().toISOString(),
        error_message: `Task type ${message.task_type} is disabled by its feature flag`,
      });
      logger.info(`Task type ${message.task_type} is disabled by its feature flag`);

      return DONE;
    }

    if (!this.handlers.has(message.task_type)) {
      await this.taskRepository.updateTask(message.taskId, {
        status: "cancelled",
        completed_at: new Date().toISOString(),
        error_message: `Unknown task type: ${message.task_type}`,
      });
      logger.warn(`Unknown task type ${message.task_type} was cancelled`);

      return DONE;
    }

    return { status: "run" };
  }

  private fence(taskId: string, ownerToken: string): TaskExecutionFence {
    return {
      ownerToken,
      assertOwned: async () => {
        if (!(await this.taskRepository.isTaskExecutionOwner({ taskId, ownerToken }))) {
          throw ownershipLostError(taskId);
        }
      },
    };
  }

  private async settle(taskId: string, ownerToken: string, result: TaskResult): Promise<void> {
    if (result.status === "pending") {
      await this.taskRepository.updateOwnedTask(taskId, ownerToken, {
        status: "queued",
        attempts: 0,
      });

      return;
    }

    await this.taskRepository.updateOwnedTask(
      taskId,
      ownerToken,
      result.status === "suspended"
        ? { status: "suspended" }
        : { status: "completed", completed_at: new Date().toISOString() },
    );
  }
}

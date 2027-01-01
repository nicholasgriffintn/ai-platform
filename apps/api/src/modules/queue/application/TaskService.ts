import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import type { TaskStatus } from "@ngriffin_uk/polychat-schemas";
import { isRecord, runEachSettled } from "@ngriffin_uk/polychat-utility-core";

import type { Task } from "~/infrastructure/database/schema";
import { normaliseIsoDateTime } from "~/infrastructure/date";
import type { TaskRepository } from "~/modules/queue/infrastructure/TaskRepository";
import {
  createTaskWorkflow,
  terminateTaskWorkflow,
} from "~/modules/queue/infrastructure/workflow-instances";
import type { IEnv } from "~/types";

import type { TaskDefinition, TaskMessage } from "./types";

const logger = getLogger({ prefix: "services/tasks" });

function presentTaskMessage(task: Task): TaskMessage {
  return {
    taskId: task.id,
    task_type: task.task_type,
    user_id: task.user_id ?? undefined,
    project_id: task.project_id ?? undefined,
    task_data: isRecord(task.task_data) ? task.task_data : {},
    priority: task.priority ?? 5,
    schedule_type: task.schedule_type ?? undefined,
    scheduled_at: task.scheduled_at ?? undefined,
    max_attempts: task.max_attempts ?? 3,
  };
}

export class TaskService {
  private env: Pick<IEnv, "TASK_WORKFLOW">;
  private taskRepository: TaskRepository;

  constructor(env: Pick<IEnv, "TASK_WORKFLOW">, taskRepository: TaskRepository) {
    this.env = env;
    this.taskRepository = taskRepository;
  }

  public async enqueueTask(taskDef: TaskDefinition): Promise<string> {
    try {
      const createdBy: "system" | "user" = taskDef.user_id ? "user" : "system";
      const scheduledAt = taskDef.scheduled_at
        ? normaliseIsoDateTime(taskDef.scheduled_at)
        : undefined;
      const taskParams = {
        id: taskDef.id,
        task_type: taskDef.task_type,
        user_id: taskDef.user_id,
        project_id: taskDef.project_id,
        task_data: taskDef.task_data,
        schedule_type: taskDef.schedule_type ?? "immediate",
        scheduled_at: scheduledAt,
        cron_expression: taskDef.cron_expression,
        priority: taskDef.priority ?? 5,
        metadata: taskDef.metadata,
        created_by: createdBy,
      };

      const taskResult = taskDef.id
        ? await this.taskRepository.createTaskIfAbsent({
            ...taskParams,
            id: taskDef.id,
          })
        : { task: await this.taskRepository.createTask(taskParams), created: true };
      const task = taskResult.task;

      if (!task) {
        throw new Error("Failed to create task record");
      }

      if (!taskResult.created && task.status !== "pending") {
        logger.info("Task already exists, skipping duplicate enqueue", {
          taskId: task.id,
          taskType: taskDef.task_type,
        });

        return task.id;
      }

      if (
        !taskResult.created &&
        (task.task_type !== taskDef.task_type ||
          task.user_id !== (taskDef.user_id ?? null) ||
          task.project_id !== (taskDef.project_id ?? null))
      ) {
        throw new Error(`Task ${task.id} conflicts with an existing task definition`);
      }

      await this.dispatchTask(task);

      logger.info("Task enqueued successfully", {
        taskId: task.id,
        taskType: taskDef.task_type,
        priority: task.priority,
      });

      return task.id;
    } catch (error) {
      logger.error("Failed to enqueue task:", error);
      throw error;
    }
  }

  public async dispatchPendingTasks(updatedBefore: Date, limit = 100): Promise<number> {
    const tasks = await this.taskRepository.getPendingTasks(limit, updatedBefore);

    await runEachSettled(tasks, (task) => this.dispatchTask(task));

    return tasks.length;
  }

  public async dispatchTask(task: Task): Promise<void> {
    if (!this.env.TASK_WORKFLOW) {
      throw new Error("TASK_WORKFLOW binding is not available; task remains pending for recovery");
    }

    const pending = task.workflow_instance_id
      ? task
      : await this.taskRepository.assignWorkflowInstance(task.id);

    if (!pending?.workflow_instance_id) {
      return;
    }

    await createTaskWorkflow(
      this.env.TASK_WORKFLOW,
      pending.workflow_instance_id,
      presentTaskMessage(pending),
    );
    await this.taskRepository.markTaskQueued(pending.id, pending.workflow_instance_id);
  }

  public retryTask(taskId: string): Promise<boolean> {
    return this.startNewRun(taskId, ["failed", "cancelled"]);
  }

  public redispatchTask(taskId: string): Promise<boolean> {
    return this.startNewRun(taskId, ["pending", "queued"]);
  }

  public async cancelTask(taskId: string): Promise<boolean> {
    const task = await this.taskRepository.cancelOpenTask(taskId);

    if (!task) {
      return false;
    }

    await this.stopRun(task);

    return true;
  }

  private async startNewRun(taskId: string, fromStatuses: readonly TaskStatus[]): Promise<boolean> {
    const previous = await this.taskRepository.getTaskById(taskId);
    const task = await this.taskRepository.reopenTask(taskId, fromStatuses);

    if (!task) {
      return false;
    }

    if (previous) {
      await this.stopRun(previous);
    }

    await this.dispatchTask(task);

    return true;
  }

  private async stopRun(task: Task): Promise<void> {
    if (task.workflow_instance_id && this.env.TASK_WORKFLOW) {
      await terminateTaskWorkflow(this.env.TASK_WORKFLOW, task.workflow_instance_id);
    }
  }
}

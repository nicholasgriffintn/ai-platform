import { ownsResource } from "@ngriffin_uk/polychat-library-policy";
import { listPageOf } from "@ngriffin_uk/polychat-schemas";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import { TaskRepository } from "~/modules/queue/infrastructure/TaskRepository";
import { readTaskWorkflowSteps } from "~/modules/queue/infrastructure/workflow-history";

import { presentPublicTask } from "./task-presentation";
import { TaskService } from "./TaskService";
import { isAccountVisibleTask } from "./taskVisibility";

export async function listUserTasks(context: ServiceContext, userId: number) {
  const tasks = (await context.repositories.get(TaskRepository).getTasksByUserId(userId)).filter(
    isAccountVisibleTask,
  );

  return listPageOf(tasks.map(presentPublicTask), (task) => task.id);
}

export async function getUserTask(context: ServiceContext, userId: number, taskId: string) {
  const task = await context.repositories.get(TaskRepository).getTaskById(taskId);

  if (!task || !ownsResource(userId, task.user_id)) {
    throw new AssistantError("Task not found", ErrorType.NOT_FOUND, 404);
  }

  const executions =
    task.workflow_instance_id && context.env.TASK_WORKFLOW
      ? await readTaskWorkflowSteps(context.env.TASK_WORKFLOW, task.workflow_instance_id)
      : [];

  return { task: presentPublicTask(task), executions };
}

export async function cancelUserTask(context: ServiceContext, userId: number, taskId: string) {
  const task = await context.repositories.get(TaskRepository).getTaskById(taskId);

  if (!task || !ownsResource(userId, task.user_id)) {
    throw new AssistantError("Task not found", ErrorType.NOT_FOUND, 404);
  }

  const taskService = new TaskService(context.env, context.repositories.get(TaskRepository));
  const cancelled = await taskService.cancelTask(taskId);

  if (!cancelled) {
    throw new AssistantError("Task cannot be cancelled", ErrorType.PARAMS_ERROR, 400);
  }

  return { message: "Task cancelled successfully" };
}

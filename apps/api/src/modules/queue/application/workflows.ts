import {
  createWorkflows,
  type PollDefinition,
  type RawTaskDefinition,
  type ScheduleDefinition,
  type TaskDefinition,
} from "@ngriffin_uk/polychat-ai-workflows";
import type { TaskType } from "@ngriffin_uk/polychat-schemas";

import { TaskRepository } from "~/modules/queue/infrastructure/TaskRepository";
import type { IEnv } from "~/types";

import { TaskService } from "./TaskService";

type CronTrigger = "*/15 * * * *" | "0 2 * * *" | "0 3 * * *" | "30 3 * * *" | "0 4 * * *";

export const workflows = createWorkflows<IEnv, TaskType, CronTrigger>({
  queue: (env) => ({
    enqueue: (request) => new TaskService(env, new TaskRepository(env)).enqueueTask(request),
  }),
});

export type AppWorkflows = typeof workflows;

export function defineTask<TPayload>(
  definition: TaskDefinition<IEnv, TPayload, TaskType>,
): TaskDefinition<IEnv, TPayload, TaskType>;
export function defineTask(
  definition: RawTaskDefinition<IEnv, TaskType>,
): RawTaskDefinition<IEnv, TaskType>;
export function defineTask<TPayload>(
  definition: TaskDefinition<IEnv, TPayload, TaskType> | RawTaskDefinition<IEnv, TaskType>,
) {
  return definition;
}

export function definePoll<TPayload>(
  definition: PollDefinition<IEnv, TPayload, TaskType>,
): PollDefinition<IEnv, TPayload, TaskType> {
  return definition;
}

export function defineSchedule(
  definition: ScheduleDefinition<IEnv, TaskType>,
): ScheduleDefinition<IEnv, TaskType> {
  return definition;
}

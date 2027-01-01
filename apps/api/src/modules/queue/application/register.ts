import {
  failStoppedWorkflowTasks,
  purgeSettledTasks,
  redispatchPendingTasks,
} from "./scheduledTasks";
import { defineSchedule, type AppWorkflows } from "./workflows";

export function registerQueueMaintenance(workflows: AppWorkflows): void {
  workflows.always(
    defineSchedule({
      name: "task-recovery",
      run: async ({ env }) => {
        await redispatchPendingTasks(env);
      },
    }),
  );

  workflows.every(
    "*/15 * * * *",
    defineSchedule({
      name: "stopped-workflow-tasks",
      run: async ({ env }) => {
        await failStoppedWorkflowTasks(env);
      },
    }),
  );

  workflows.every(
    "*/15 * * * *",
    defineSchedule({
      name: "settled-task-purge",
      run: async ({ env }) => {
        await purgeSettledTasks(env);
      },
    }),
  );
}

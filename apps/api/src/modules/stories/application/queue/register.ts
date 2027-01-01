import { STORIES_JOB_TASK_TYPE } from "@ngriffin_uk/polychat-schemas";

import { defineSchedule, type AppWorkflows } from "~/modules/queue/application/workflows";

import { rollUpStoryCoverage } from "../coverage";
import { runStoriesMaintenance } from "../maintenance";
import { storiesJob } from "./stories-job";

export function registerStoriesQueue(workflows: AppWorkflows): void {
  workflows.on(STORIES_JOB_TASK_TYPE, storiesJob);
  workflows.every(
    "30 3 * * *",
    defineSchedule({
      name: "stories-maintenance",
      run: async ({ env }) => {
        await runStoriesMaintenance(env);
      },
    }),
  );
  workflows.every(
    "30 3 * * *",
    defineSchedule({
      name: "stories-coverage-rollup",
      run: async ({ env }) => {
        await rollUpStoryCoverage(env);
      },
    }),
  );
}

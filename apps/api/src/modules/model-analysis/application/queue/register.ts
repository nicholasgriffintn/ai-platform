import { SCHEDULES } from "~/config/schedules";
import { d1WritesAllowed } from "~/modules/infra/application/write-breaker";
import { TaskService } from "~/modules/queue/application/TaskService";
import { defineSchedule, type AppWorkflows } from "~/modules/queue/application/workflows";
import { TaskRepository } from "~/modules/queue/infrastructure/TaskRepository";

import { ArtificialAnalysisIngestHandler } from "./ArtificialAnalysisIngestHandler";
import { ArtificialAnalysisScoringHandler } from "./ArtificialAnalysisScoringHandler";

export function registerModelAnalysisQueue(workflows: AppWorkflows): void {
  workflows.register("artificial_analysis_ingest", new ArtificialAnalysisIngestHandler());
  workflows.register("artificial_analysis_scoring", new ArtificialAnalysisScoringHandler());

  workflows.every(
    SCHEDULES.MODEL_ANALYSIS,
    defineSchedule({
      name: "model-analysis-ingest",
      enabledWhen: async (env) =>
        Boolean(env.ARTIFICIAL_ANALYSIS_API_KEY) && (await d1WritesAllowed(env)),
      run: async ({ env }) => {
        await new TaskService(env, new TaskRepository(env)).enqueueTask({
          task_type: "artificial_analysis_ingest",
          task_data: {},
          priority: 6,
        });
      },
    }),
  );
}

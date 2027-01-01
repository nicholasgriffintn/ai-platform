import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { and, eq, isNull } from "drizzle-orm";

import { createDatabaseClient } from "~/infrastructure/database/client";
import { trainingExamples } from "~/infrastructure/database/schema";
import { TaskService } from "~/modules/queue/application/TaskService";
import { TaskRepository } from "~/modules/queue/infrastructure/TaskRepository";
import type { IEnv } from "~/types";

const logger = getLogger({ prefix: "modules/model-datasets/schedule" });

export async function scheduleTrainingQualityScoring(env: IEnv): Promise<void> {
  try {
    const unscoredExample = await createDatabaseClient(env.DB)
      .select({ id: trainingExamples.id })
      .from(trainingExamples)
      .where(
        and(isNull(trainingExamples.quality_score), eq(trainingExamples.include_in_training, true)),
      )
      .limit(1)
      .get();

    if (!unscoredExample) {
      logger.info("No unscored training examples found for quality scoring");

      return;
    }

    const taskService = new TaskService(env, new TaskRepository(env));

    await taskService.enqueueTask({
      task_type: "training_quality_scoring",
      task_data: {
        batchSize: 100,
        minDaysOld: 1,
      },
      priority: 7,
    });

    logger.info("Training quality scoring task scheduled");
  } catch (error) {
    logger.error("Failed to schedule training quality scoring:", error);
    throw error;
  }
}

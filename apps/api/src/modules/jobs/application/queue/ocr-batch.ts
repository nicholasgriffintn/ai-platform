import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { ownsResource } from "@ngriffin_uk/polychat-library-policy";
import { pollingSchedule, TaskError } from "@ngriffin_uk/polychat-library-tasks";
import { getErrorMessage } from "@ngriffin_uk/polychat-utility-server/errors";

import {
  ocrBatchPayloadSchema,
  type OcrBatchPayload,
} from "~/modules/jobs/application/ocr-batch/batch";
import {
  ocrBatchStageSchema,
  pollOcrBatch,
  type OcrBatchStage,
} from "~/modules/jobs/application/ocr-batch/poll";
import {
  finishOcrBatch,
  recordOcrResult,
  storedOcrResultSchema,
  storeOcrResult,
} from "~/modules/jobs/application/ocr-batch/results";
import {
  abandonOcrBatch,
  cleanUpOcrBatch,
  failOcrBatch,
} from "~/modules/jobs/application/ocr-batch/settle";
import type { TaskSteps } from "~/modules/queue/application/types";
import { defineTask } from "~/modules/queue/application/workflows";
import type { IEnv } from "~/types";

const logger = getLogger({ prefix: "jobs/ocr-batch" });
const POLL_DELAYS_SECONDS = [5, 10, 20, 30, 60, 120, 300];
const MAX_ROUNDS = 1_000;

async function runRound(
  env: IEnv,
  payload: OcrBatchPayload,
  steps: TaskSteps,
  round: number,
): Promise<OcrBatchStage> {
  const stage = await steps.value(`poll-${round}`, ocrBatchStageSchema, () =>
    pollOcrBatch(env, payload),
  );

  if (stage === "waiting" || stage === "done") {
    return stage;
  }

  if (stage === "succeeded") {
    const stored = await steps.value(`store-${round}`, storedOcrResultSchema, () =>
      storeOcrResult(env, payload),
    );

    await steps.run(`record-${round}`, () => recordOcrResult(env, payload, stored));
    await steps.run(`finish-${round}`, () => finishOcrBatch(env, payload, stored));
  }

  await steps.run(`cleanup-${round}`, () => cleanUpOcrBatch(env, payload));

  return "done";
}

export const ocrBatch = defineTask({
  payload: ocrBatchPayloadSchema,
  durable: true,
  handle: async (payload, { env, execution, message }) => {
    if (
      !ownsResource(payload.userId, message.user_id) ||
      message.project_id !== payload.projectId
    ) {
      throw new TaskError("invalid_payload", "OCR batch task does not match its owner");
    }

    const { steps } = execution;

    for (let round = 0; round < MAX_ROUNDS; round++) {
      let stage: OcrBatchStage;

      try {
        stage = await runRound(env, payload, steps, round);
      } catch (error) {
        logger.warn("OCR batch round failed", {
          outputId: payload.outputId,
          round,
          error: getErrorMessage(error),
        });
        stage = await steps.value(`abandon-${round}`, ocrBatchStageSchema, () =>
          abandonOcrBatch(env, payload),
        );
      }

      if (stage === "done") {
        return;
      }

      await steps.sleep(
        `poll-wait-${round}`,
        pollingSchedule({ attempt: round, delaysSeconds: POLL_DELAYS_SECONDS }).delaySeconds,
      );
    }

    throw new Error("OCR batch could not be settled");
  },
  onFinalFailure: (payload, _error, { env }) => failOcrBatch(env, payload),
});

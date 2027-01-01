import {
  cleanupOcrBatchProviderResources,
  getOcrBatchProviderCleanupState,
  withoutOcrBatchProviderCleanup,
} from "@ngriffin_uk/polychat-ai-providers";

import { OutputRepository } from "~/modules/outputs/infrastructure/OutputRepository";
import type { IEnv } from "~/types";

import {
  finishedContent,
  isJobActive,
  loadOcrBatch,
  type OcrBatch,
  type OcrBatchPayload,
} from "./batch";
import type { OcrBatchStage } from "./poll";
import { discardUnrecordedResult } from "./results";

const FAILURE_MESSAGE = "OCR batch polling failed after its final retry";

async function save(
  { context, output, user }: OcrBatch,
  status: OcrBatch["output"]["status"],
  content: Record<string, unknown>,
): Promise<void> {
  await context.repositories.get(OutputRepository).updateOutput(output.id, {
    status,
    expectedRevision: output.revision,
    updatedByUserId: user.id,
    content,
  });
}

export async function cleanUpOcrBatch(env: IEnv, payload: OcrBatchPayload): Promise<void> {
  const batch = await loadOcrBatch(env, payload);
  const cleanup = batch ? getOcrBatchProviderCleanupState(batch.content) : null;

  if (!batch || !cleanup) {
    return;
  }

  await cleanupOcrBatchProviderResources(
    batch.client,
    { env, user: batch.user },
    { id: cleanup.jobId, output_file: cleanup.outputFileId, error_file: cleanup.errorFileId },
  );
  await save(batch, batch.output.status, withoutOcrBatchProviderCleanup(batch.content));
}

export async function abandonOcrBatch(env: IEnv, payload: OcrBatchPayload): Promise<OcrBatchStage> {
  const batch = await loadOcrBatch(env, payload);

  if (!batch) {
    return "done";
  }

  const { client, content, output, user } = batch;

  if (getOcrBatchProviderCleanupState(content)) {
    return "waiting";
  }

  if (output.status !== "pending") {
    return "done";
  }

  const deleting = content.batchStatus === "deletion_pending";
  const job = await client.cancel({ env, user, jobId: payload.jobId }).catch(() => null);

  if (!job || isJobActive(job)) {
    await save(batch, "pending", {
      ...content,
      batchStatus: deleting ? "deletion_pending" : "cleanup_pending",
      error: FAILURE_MESSAGE,
    });

    return "waiting";
  }

  await discardUnrecordedResult(batch);
  await save(
    batch,
    "failed",
    finishedContent(content, job, {
      batchStatus: deleting ? "deletion_pending" : "failed",
      error: FAILURE_MESSAGE,
    }),
  );

  return "waiting";
}

export async function failOcrBatch(env: IEnv, payload: OcrBatchPayload): Promise<void> {
  const batch = await loadOcrBatch(env, payload);

  if (batch?.output.status !== "pending") {
    return;
  }

  await save(
    batch,
    "failed",
    finishedContent(
      batch.content,
      { id: payload.jobId },
      { batchStatus: "failed", error: FAILURE_MESSAGE },
    ),
  );
}

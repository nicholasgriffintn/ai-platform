import { getOcrBatchProviderCleanupState } from "@ngriffin_uk/polychat-ai-providers";
import { z } from "zod/v4";

import { updateOutput } from "~/modules/outputs/application";
import { requireProjectAccess } from "~/modules/workspaces/application/access";
import type { IEnv } from "~/types";

import {
  finishedContent,
  isJobActive,
  jobProgress,
  loadOcrBatch,
  type OcrBatch,
  type OcrBatchPayload,
} from "./batch";

export const ocrBatchStageSchema = z.enum(["waiting", "succeeded", "cleanup", "done"]);

export type OcrBatchStage = z.infer<typeof ocrBatchStageSchema>;

const OCR_BATCH_TIMEOUT_MS = 25 * 60 * 60 * 1000;
const TIMEOUT_MESSAGE = "OCR batch exceeded its 25-hour polling window";
const STOPPED_BATCH_STATUS: Record<string, string> = {
  cancellation_requested: "cancelled",
  cleanup_pending: "failed",
  deletion_pending: "deletion_pending",
};

async function save(
  { context, user, output, content }: OcrBatch,
  status: "pending" | "failed",
  next: Record<string, unknown>,
): Promise<void> {
  if (output.status === status && JSON.stringify(next) === JSON.stringify(content)) {
    return;
  }

  await updateOutput(context, user.id, output.id, {
    status,
    expectedRevision: output.revision,
    content: next,
  });
}

async function stopTimedOutBatch(batch: OcrBatch, jobId: string): Promise<OcrBatchStage> {
  const job = await batch.client.cancel({ env: batch.context.env, user: batch.user, jobId });

  if (isJobActive(job)) {
    await save(batch, "pending", {
      ...batch.content,
      batchStatus: "cleanup_pending",
      error: TIMEOUT_MESSAGE,
    });

    return "waiting";
  }

  await save(
    batch,
    "failed",
    finishedContent(batch.content, job, { batchStatus: "timeout", error: TIMEOUT_MESSAGE }),
  );

  return "cleanup";
}

export async function pollOcrBatch(env: IEnv, payload: OcrBatchPayload): Promise<OcrBatchStage> {
  const batch = await loadOcrBatch(env, payload);

  if (!batch) {
    return "done";
  }

  const { client, content, context, output, user } = batch;

  if (getOcrBatchProviderCleanupState(content)) {
    return "cleanup";
  }

  if (output.status !== "pending") {
    return "done";
  }

  if (payload.projectId) {
    await requireProjectAccess(context, payload.projectId);
  }

  const startedAt = Date.parse(payload.startedAt);

  if (!Number.isFinite(startedAt) || Date.now() - startedAt > OCR_BATCH_TIMEOUT_MS) {
    return stopTimedOutBatch(batch, payload.jobId);
  }

  const request = { env: context.env, user, jobId: payload.jobId };
  const stoppedStatus = STOPPED_BATCH_STATUS[String(content.batchStatus)];
  let job = await client.get(request);

  if (stoppedStatus && (job.status === "QUEUED" || job.status === "RUNNING")) {
    job = await client.cancel(request);
  }

  if (isJobActive(job)) {
    await save(batch, "pending", {
      ...content,
      batchStatus: stoppedStatus ? content.batchStatus : job.status.toLowerCase(),
      progress: jobProgress(job),
    });

    return "waiting";
  }

  if (stoppedStatus) {
    await save(batch, "failed", finishedContent(content, job, { batchStatus: stoppedStatus }));

    return "cleanup";
  }

  if (job.status === "SUCCESS") {
    await save(batch, "pending", { ...content, batchStatus: "persisting" });

    return "succeeded";
  }

  await save(
    batch,
    "failed",
    finishedContent(content, job, {
      batchStatus: job.status === "CANCELLED" ? "cancelled" : "failed",
      error: "Mistral OCR batch did not complete successfully",
      progress: jobProgress(job),
    }),
  );

  return "cleanup";
}

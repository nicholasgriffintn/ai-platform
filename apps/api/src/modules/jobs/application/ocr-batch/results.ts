import {
  MAX_OCR_BATCH_RESULT_BYTES,
  type MistralOcrBatchJob,
} from "@ngriffin_uk/polychat-ai-providers";
import { ownsResource } from "@ngriffin_uk/polychat-library-policy";
import { isRecord } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { ResponseBodyTooLargeError } from "@ngriffin_uk/polychat-utility-server/http";
import { getUtf8ByteLength } from "@ngriffin_uk/polychat-utility-server/strings";
import { z } from "zod/v4";

import { StorageService } from "~/infrastructure/storage";
import { createOutput, updateOutput } from "~/modules/outputs/application";
import { isOutputDeletionPending } from "~/modules/outputs/application/deletion";
import { OutputRepository } from "~/modules/outputs/infrastructure/OutputRepository";
import type { IEnv } from "~/types";

import {
  finishedContent,
  jobProgress,
  loadOcrBatch,
  type OcrBatch,
  type OcrBatchPayload,
} from "./batch";

const RESULT_MIME_TYPE = "application/x-ndjson";

export const storedOcrResultSchema = z.object({
  byteSize: z.number().int().nonnegative().nullable(),
  outputFile: z.string().nullable(),
  errorFile: z.string().nullable(),
  progress: z.object({
    total: z.number(),
    completed: z.number(),
    succeeded: z.number(),
    failed: z.number(),
  }),
});

export type StoredOcrResult = z.infer<typeof storedOcrResultSchema>;

function resultOutputId(batch: OcrBatch): string {
  return `ocr-batch-result:${batch.output.id}`;
}

function resultStorageKey({ output, user }: OcrBatch): string {
  const scope = output.project_id
    ? `projects/${encodeURIComponent(output.project_id)}`
    : `users/${user.id}`;

  return `ocr/${scope}/${encodeURIComponent(output.id)}/results.jsonl`;
}

async function hasRecordedResult(batch: OcrBatch): Promise<boolean> {
  const { context, output, user } = batch;
  const record = await context.repositories
    .get(OutputRepository)
    .getOutputIncludingDeleting(resultOutputId(batch));

  if (!record) {
    return false;
  }

  if (
    isOutputDeletionPending(record) ||
    record.capability_id !== "ocr" ||
    record.kind !== "ocr_batch_result" ||
    record.parent_output_id !== output.id ||
    !ownsResource(user.id, record.created_by_user_id) ||
    record.project_id !== output.project_id ||
    record.storage_key !== resultStorageKey(batch)
  ) {
    throw new AssistantError(
      "OCR batch result identity conflicts with another Output",
      ErrorType.CONFLICT_ERROR,
      409,
    );
  }

  return true;
}

async function requirePersistingBatch(env: IEnv, payload: OcrBatchPayload): Promise<OcrBatch> {
  const batch = await loadOcrBatch(env, payload);

  if (batch?.output.status !== "pending" || batch.content.batchStatus !== "persisting") {
    throw new AssistantError(
      "OCR batch is no longer being persisted",
      ErrorType.CONFLICT_ERROR,
      409,
    );
  }

  return batch;
}

async function downloadResult(batch: OcrBatch, job: MistralOcrBatchJob): Promise<string | null> {
  const request = { env: batch.context.env, user: batch.user };

  try {
    const output = job.outputs?.length
      ? job.outputs.map((result) => JSON.stringify(result)).join("\n")
      : job.output_file
        ? await batch.client.downloadFile({
            ...request,
            fileId: job.output_file,
            maxBytes: MAX_OCR_BATCH_RESULT_BYTES,
          })
        : "";
    const separatorBytes = output && job.error_file ? 1 : 0;
    const errors = job.error_file
      ? await batch.client.downloadFile({
          ...request,
          fileId: job.error_file,
          maxBytes: Math.max(
            0,
            MAX_OCR_BATCH_RESULT_BYTES - getUtf8ByteLength(output) - separatorBytes,
          ),
        })
      : "";
    const result = [output, errors].filter(Boolean).join("\n");

    return getUtf8ByteLength(result) > MAX_OCR_BATCH_RESULT_BYTES ? null : result;
  } catch (error) {
    if (error instanceof ResponseBodyTooLargeError) {
      return null;
    }

    throw error;
  }
}

function getSourceIds(content: Record<string, unknown>): string[] {
  const inputs: unknown[] = Array.isArray(content.inputs) ? content.inputs : [];

  return [
    ...new Set(
      inputs.flatMap((input) =>
        isRecord(input) && input.type === "source" && typeof input.resourceId === "string"
          ? [input.resourceId]
          : [],
      ),
    ),
  ];
}

export async function storeOcrResult(
  env: IEnv,
  payload: OcrBatchPayload,
): Promise<StoredOcrResult> {
  const batch = await requirePersistingBatch(env, payload);

  await hasRecordedResult(batch);

  const job = await batch.client.get({
    env: batch.context.env,
    user: batch.user,
    jobId: payload.jobId,
  });
  const result = await downloadResult(batch, job);

  if (result !== null) {
    await StorageService.forPrivateAssets(batch.context).uploadObject(
      resultStorageKey(batch),
      result,
      { httpMetadata: { contentType: RESULT_MIME_TYPE } },
    );
  }

  return {
    byteSize: result === null ? null : getUtf8ByteLength(result),
    outputFile: job.output_file ?? null,
    errorFile: job.error_file ?? null,
    progress: jobProgress(job),
  };
}

export async function recordOcrResult(
  env: IEnv,
  payload: OcrBatchPayload,
  stored: StoredOcrResult,
): Promise<void> {
  if (stored.byteSize === null) {
    return;
  }

  const batch = await requirePersistingBatch(env, payload);
  const { content, context, output, user } = batch;

  if (!(await hasRecordedResult(batch))) {
    await createOutput(
      context,
      user.id,
      {
        projectId: output.project_id ?? undefined,
        conversationId: output.conversation_id ?? undefined,
        parentOutputId: output.id,
        capabilityId: "ocr",
        groupId: output.id,
        kind: "ocr_batch_result",
        title: `${output.title} results`,
        status: "ready",
        content: {
          providerJobId: payload.jobId,
          total: stored.progress.total,
          succeeded: stored.progress.succeeded,
          failed: stored.progress.failed,
        },
        file: {
          key: resultStorageKey(batch),
          mimeType: RESULT_MIME_TYPE,
          filename: "ocr-results.jsonl",
          byteSize: stored.byteSize,
        },
      },
      { id: resultOutputId(batch) },
    );
  }

  const sourceIds = getSourceIds(content);

  if (sourceIds.length > 0) {
    await context.repositories
      .get(OutputRepository)
      .attachSources(resultOutputId(batch), sourceIds);
  }
}

export async function finishOcrBatch(
  env: IEnv,
  payload: OcrBatchPayload,
  stored: StoredOcrResult,
): Promise<void> {
  const batch = await loadOcrBatch(env, payload);

  if (!batch || batch.output.status !== "pending") {
    return;
  }

  const { content, context, output, user } = await requirePersistingBatch(env, payload);
  const succeeded = stored.byteSize !== null && stored.progress.succeeded > 0;
  const job = {
    id: payload.jobId,
    output_file: stored.outputFile,
    error_file: stored.errorFile,
  };
  const outcome =
    stored.byteSize === null
      ? { batchStatus: "failed", error: "OCR batch result exceeded the 20 MiB ingestion limit" }
      : {
          batchStatus: !succeeded ? "failed" : stored.progress.failed > 0 ? "partial" : "completed",
          resultOutputId: resultOutputId(batch),
          progress: stored.progress,
        };

  await updateOutput(context, user.id, output.id, {
    status: succeeded ? "ready" : "failed",
    expectedRevision: output.revision,
    content: finishedContent(content, job, outcome),
  });
}

export async function discardUnrecordedResult(batch: OcrBatch): Promise<void> {
  if (!(await hasRecordedResult(batch))) {
    await StorageService.forPrivateAssets(batch.context).deleteObject(resultStorageKey(batch));
  }
}

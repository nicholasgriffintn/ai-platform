import {
  MistralOcrBatchClient,
  type MistralOcrBatchJob,
  type OcrBatchClient,
  withOcrBatchProviderCleanup,
} from "@ngriffin_uk/polychat-ai-providers";
import { ownsResource } from "@ngriffin_uk/polychat-library-policy";
import { z } from "zod/v4";

import { createServiceContext, type ServiceContext } from "~/infrastructure/context/serviceContext";
import { providerRuntime } from "~/infrastructure/providers/runtime";
import { parseOutputContent } from "~/modules/outputs/application/deletion";
import {
  OutputRepository,
  type OutputRecord,
} from "~/modules/outputs/infrastructure/OutputRepository";
import { UserRepository } from "~/modules/user/infrastructure/UserRepository";
import type { IEnv, IUser } from "~/types";

export const ocrBatchPayloadSchema = z.object({
  outputId: z.string().min(1),
  jobId: z.string().min(1),
  userId: z.number().int().positive(),
  projectId: z.string().min(1).optional(),
  model: z.string().min(1),
  startedAt: z.string().min(1),
});

export type OcrBatchPayload = z.infer<typeof ocrBatchPayloadSchema>;

export interface OcrBatch {
  context: ServiceContext;
  user: IUser;
  output: OutputRecord;
  content: Record<string, unknown>;
  client: OcrBatchClient;
}

const ACTIVE_JOB_STATUSES = new Set(["QUEUED", "RUNNING", "CANCELLATION_REQUESTED"]);

export function isJobActive(job: Pick<MistralOcrBatchJob, "status">): boolean {
  return ACTIVE_JOB_STATUSES.has(job.status);
}

export function jobProgress(job: MistralOcrBatchJob) {
  return {
    total: job.total_requests,
    completed: job.completed_requests,
    succeeded: job.succeeded_requests,
    failed: job.failed_requests,
  };
}

export function finishedContent(
  content: Record<string, unknown>,
  job: Pick<MistralOcrBatchJob, "id" | "output_file" | "error_file">,
  outcome: Record<string, unknown>,
): Record<string, unknown> {
  return withOcrBatchProviderCleanup(
    { ...content, ...outcome, completedAt: new Date().toISOString() },
    job,
  );
}

export async function loadOcrBatch(env: IEnv, payload: OcrBatchPayload): Promise<OcrBatch | null> {
  const system = createServiceContext({ env });
  const [user, output] = await Promise.all([
    system.repositories.get(UserRepository).getUserById(payload.userId),
    system.repositories.get(OutputRepository).getOutputIncludingDeleting(payload.outputId),
  ]);

  if (!user || !output) {
    return null;
  }

  const content = parseOutputContent(output.content);

  if (
    output.capability_id !== "ocr" ||
    output.kind !== "ocr_batch" ||
    !ownsResource(payload.userId, output.created_by_user_id) ||
    (output.project_id ?? undefined) !== payload.projectId ||
    content.providerJobId !== payload.jobId
  ) {
    return null;
  }

  return {
    context: createServiceContext({ env, user }),
    user,
    output,
    content,
    client: new MistralOcrBatchClient(providerRuntime),
  };
}

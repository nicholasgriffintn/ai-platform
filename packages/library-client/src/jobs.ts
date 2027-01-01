import {
  jobSchema,
  startedJobListSchema,
  type CreateJobRequest,
  type Job,
  type JobKind,
  type JobOf,
  type StartedJobList,
} from "@ngriffin_uk/polychat-schemas";

import { listApiItems, requestApi } from "./openapi-client.js";

function isJobOf<TKind extends JobKind>(kind: TKind, job: Job): job is JobOf<TKind> {
  return job.kind === kind;
}

export async function startJobs(request: CreateJobRequest): Promise<StartedJobList> {
  return startedJobListSchema.parse(
    await requestApi("post", "/jobs", { body: request, timeoutMs: null }),
  );
}

export async function startJobOfKind<TKind extends JobKind>(
  request: Extract<CreateJobRequest, { kind: TKind }>,
): Promise<JobOf<TKind>> {
  const started = await startJobs(request);
  const job = started.data.find((candidate): candidate is JobOf<TKind> =>
    isJobOf(request.kind, candidate),
  );

  if (!job) {
    throw new Error(started.rejected[0]?.error ?? `The ${request.kind} job was not started`);
  }

  return job;
}

export async function listJobsOfKind<TKind extends JobKind>(
  kind: TKind,
  query: { project_id?: string; external_id?: string } = {},
): Promise<JobOf<TKind>[]> {
  const listed = await listApiItems("/jobs", { query: { kind, ...query } });

  return listed.map((job) => jobSchema.parse(job)).filter((job) => isJobOf(kind, job));
}

export async function readJobOfKind<TKind extends JobKind>(
  kind: TKind,
  jobId: string,
  projectId?: string,
): Promise<JobOf<TKind>> {
  const job = jobSchema.parse(
    await requestApi("get", "/jobs/{job_id}", {
      path: { job_id: jobId },
      query: { kind, project_id: projectId },
    }),
  );

  if (!isJobOf(kind, job)) {
    throw new Error(`Job ${jobId} is not a ${kind} job`);
  }

  return job;
}

export async function cancelJob(jobId: string, kind?: JobKind): Promise<Job> {
  return jobSchema.parse(
    await requestApi("post", "/jobs/{job_id}/cancel", {
      path: { job_id: jobId },
      query: { kind },
    }),
  );
}

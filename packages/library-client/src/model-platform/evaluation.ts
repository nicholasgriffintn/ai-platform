import type {
  CreateEvalSuiteRequest,
  CreateGraderRequest,
  EvalCaseResult,
  EvalRun,
  EvalSuite,
  Grader,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "../openapi-client.js";

export async function listGraders(workspaceId: string, projectId?: string): Promise<Grader[]> {
  return (
    await requestApi("get", "/model_platform/workspaces/{workspace_id}/graders", {
      path: { workspace_id: workspaceId },
      query: { project_id: projectId },
    })
  ).graders;
}

export function createGrader(workspaceId: string, input: CreateGraderRequest): Promise<Grader> {
  return requestApi("post", "/model_platform/workspaces/{workspace_id}/graders", {
    path: { workspace_id: workspaceId },
    body: input,
  });
}

export function updateGrader(
  workspaceId: string,
  graderId: string,
  input: CreateGraderRequest,
): Promise<Grader> {
  return requestApi("patch", "/model_platform/workspaces/{workspace_id}/graders/{grader_id}", {
    path: { workspace_id: workspaceId, grader_id: graderId },
    body: input,
  });
}

export async function deleteGrader(workspaceId: string, graderId: string): Promise<void> {
  await requestApi("delete", "/model_platform/workspaces/{workspace_id}/graders/{grader_id}", {
    path: { workspace_id: workspaceId, grader_id: graderId },
  });
}

export function previewGrader(
  workspaceId: string,
  graderId: string,
  input: { output: string; expected?: string },
): Promise<{ score: number | null }> {
  return requestApi(
    "post",
    "/model_platform/workspaces/{workspace_id}/graders/{grader_id}/preview",
    { path: { workspace_id: workspaceId, grader_id: graderId }, body: input },
  );
}

export async function listEvalSuites(
  workspaceId: string,
  projectId?: string,
): Promise<EvalSuite[]> {
  return (
    await requestApi("get", "/model_platform/workspaces/{workspace_id}/eval_suites", {
      path: { workspace_id: workspaceId },
      query: { project_id: projectId },
    })
  ).suites;
}

export function createEvalSuite(
  workspaceId: string,
  input: CreateEvalSuiteRequest,
): Promise<EvalSuite> {
  return requestApi("post", "/model_platform/workspaces/{workspace_id}/eval_suites", {
    path: { workspace_id: workspaceId },
    body: input,
  });
}

export async function deleteEvalSuite(workspaceId: string, suiteId: string): Promise<void> {
  await requestApi("delete", "/model_platform/workspaces/{workspace_id}/eval_suites/{suite_id}", {
    path: { workspace_id: workspaceId, suite_id: suiteId },
  });
}

export async function startEvalRuns(
  workspaceId: string,
  suiteId: string,
  routeIds: string[],
  options: { batch?: boolean } = {},
): Promise<EvalRun[]> {
  return (
    await requestApi(
      "post",
      "/model_platform/workspaces/{workspace_id}/eval_suites/{suite_id}/runs",
      {
        path: { workspace_id: workspaceId, suite_id: suiteId },
        body: { routeIds, batch: options.batch === true },
      },
    )
  ).runs;
}

export async function listEvalRuns(workspaceId: string, suiteId: string): Promise<EvalRun[]> {
  return (
    await requestApi(
      "get",
      "/model_platform/workspaces/{workspace_id}/eval_suites/{suite_id}/runs",
      { path: { workspace_id: workspaceId, suite_id: suiteId } },
    )
  ).runs;
}

export async function listEvalCaseResults(
  workspaceId: string,
  runId: string,
): Promise<EvalCaseResult[]> {
  return (
    await requestApi(
      "get",
      "/model_platform/workspaces/{workspace_id}/eval_runs/{run_id}/results",
      { path: { workspace_id: workspaceId, run_id: runId } },
    )
  ).results;
}

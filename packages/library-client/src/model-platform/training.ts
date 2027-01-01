import type {
  StartTrainingRunRequest,
  TrainingPlan,
  TrainingPlanRequest,
  TrainingRecommendation,
  TrainingRecommendationRequest,
  TrainingRun,
  TrainingRunSummary,
  TrainingStartResult,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "../openapi-client.js";

export function recommendTraining(
  workspaceId: string,
  input: TrainingRecommendationRequest,
): Promise<TrainingRecommendation> {
  return requestApi("post", "/model_platform/workspaces/{workspace_id}/training/recommend", {
    path: { workspace_id: workspaceId },
    body: input,
  });
}

export function planTraining(
  workspaceId: string,
  input: TrainingPlanRequest,
): Promise<TrainingPlan> {
  return requestApi("post", "/model_platform/workspaces/{workspace_id}/training/plan", {
    path: { workspace_id: workspaceId },
    body: input,
  });
}

export async function listTrainingRuns(
  workspaceId: string,
  projectId?: string,
): Promise<TrainingRunSummary[]> {
  return (
    await requestApi("get", "/model_platform/workspaces/{workspace_id}/training/runs", {
      path: { workspace_id: workspaceId },
      query: { project_id: projectId },
    })
  ).runs;
}

export function startTrainingRun(
  workspaceId: string,
  input: StartTrainingRunRequest,
): Promise<TrainingStartResult> {
  return requestApi("post", "/model_platform/workspaces/{workspace_id}/training/runs", {
    path: { workspace_id: workspaceId },
    body: input,
  });
}

export function getTrainingRun(workspaceId: string, runId: string): Promise<TrainingRun> {
  return requestApi("get", "/model_platform/workspaces/{workspace_id}/training/runs/{run_id}", {
    path: { workspace_id: workspaceId, run_id: runId },
  });
}

export function cancelTrainingRun(workspaceId: string, runId: string): Promise<TrainingRun> {
  return requestApi(
    "post",
    "/model_platform/workspaces/{workspace_id}/training/runs/{run_id}/cancel",
    { path: { workspace_id: workspaceId, run_id: runId } },
  );
}

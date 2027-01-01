import type {
  AliasDetail,
  AliasesResponse,
  CreateAliasRequest,
  CreateDeploymentRequest,
  CreateRouteRequest,
  DeploymentAction,
  DeploymentDetail,
  DeploymentPlan,
  DeploymentPlanRequest,
  DeploymentsResponse,
  DeploymentStartResult,
  ModelAlias,
  ModelDeployment,
  ModelRoute,
  PlaygroundRequest,
  PlaygroundResponse,
  PromoteAliasRequest,
  PromotionResult,
  RouteHealth,
  RoutesResponse,
  RouteSuggestion,
  ScaleDeploymentRequest,
  UpdateAliasRequest,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "../openapi-client.js";

export function planDeployment(
  workspaceId: string,
  input: DeploymentPlanRequest,
): Promise<DeploymentPlan> {
  return requestApi("post", "/model_platform/workspaces/{workspace_id}/deployments/plan", {
    path: { workspace_id: workspaceId },
    body: input,
  });
}

export async function listDeployments(
  workspaceId: string,
  projectId?: string,
): Promise<DeploymentsResponse["deployments"]> {
  return (
    await requestApi("get", "/model_platform/workspaces/{workspace_id}/deployments", {
      path: { workspace_id: workspaceId },
      query: { project_id: projectId },
    })
  ).deployments;
}

export function createDeployment(
  workspaceId: string,
  input: CreateDeploymentRequest,
): Promise<DeploymentStartResult> {
  return requestApi("post", "/model_platform/workspaces/{workspace_id}/deployments", {
    path: { workspace_id: workspaceId },
    body: input,
  });
}

export function getDeployment(
  workspaceId: string,
  deploymentId: string,
): Promise<DeploymentDetail> {
  return requestApi(
    "get",
    "/model_platform/workspaces/{workspace_id}/deployments/{deployment_id}",
    { path: { workspace_id: workspaceId, deployment_id: deploymentId } },
  );
}

export function scaleDeployment(
  workspaceId: string,
  deploymentId: string,
  input: ScaleDeploymentRequest,
): Promise<ModelDeployment> {
  return requestApi(
    "patch",
    "/model_platform/workspaces/{workspace_id}/deployments/{deployment_id}",
    { path: { workspace_id: workspaceId, deployment_id: deploymentId }, body: input },
  );
}

export function changeDeploymentState(
  workspaceId: string,
  deploymentId: string,
  action: DeploymentAction,
): Promise<ModelDeployment> {
  return requestApi(
    "post",
    "/model_platform/workspaces/{workspace_id}/deployments/{deployment_id}/actions",
    { path: { workspace_id: workspaceId, deployment_id: deploymentId }, body: { action } },
  );
}

export function runDeploymentPlayground(
  workspaceId: string,
  deploymentId: string,
  input: PlaygroundRequest,
): Promise<PlaygroundResponse> {
  return requestApi(
    "post",
    "/model_platform/workspaces/{workspace_id}/deployments/{deployment_id}/playground",
    { path: { workspace_id: workspaceId, deployment_id: deploymentId }, body: input },
  );
}

export async function listAliases(
  workspaceId: string,
  projectId?: string,
): Promise<AliasesResponse["aliases"]> {
  return (
    await requestApi("get", "/model_platform/workspaces/{workspace_id}/aliases", {
      path: { workspace_id: workspaceId },
      query: { project_id: projectId },
    })
  ).aliases;
}

export function createAlias(workspaceId: string, input: CreateAliasRequest): Promise<ModelAlias> {
  return requestApi("post", "/model_platform/workspaces/{workspace_id}/aliases", {
    path: { workspace_id: workspaceId },
    body: input,
  });
}

export function getAlias(workspaceId: string, aliasId: string): Promise<AliasDetail> {
  return requestApi("get", "/model_platform/workspaces/{workspace_id}/aliases/{alias_id}", {
    path: { workspace_id: workspaceId, alias_id: aliasId },
  });
}

export function updateAlias(
  workspaceId: string,
  aliasId: string,
  input: UpdateAliasRequest,
): Promise<ModelAlias> {
  return requestApi("patch", "/model_platform/workspaces/{workspace_id}/aliases/{alias_id}", {
    path: { workspace_id: workspaceId, alias_id: aliasId },
    body: input,
  });
}

export async function deleteAlias(workspaceId: string, aliasId: string): Promise<void> {
  await requestApi("delete", "/model_platform/workspaces/{workspace_id}/aliases/{alias_id}", {
    path: { workspace_id: workspaceId, alias_id: aliasId },
  });
}

export function promoteAlias(
  workspaceId: string,
  aliasId: string,
  input: PromoteAliasRequest,
): Promise<PromotionResult> {
  return requestApi(
    "post",
    "/model_platform/workspaces/{workspace_id}/aliases/{alias_id}/promote",
    { path: { workspace_id: workspaceId, alias_id: aliasId }, body: input },
  );
}

export function rollbackAlias(workspaceId: string, aliasId: string): Promise<ModelAlias> {
  return requestApi(
    "post",
    "/model_platform/workspaces/{workspace_id}/aliases/{alias_id}/rollback",
    { path: { workspace_id: workspaceId, alias_id: aliasId } },
  );
}

export async function listModelRoutes(
  workspaceId: string,
  projectId?: string,
): Promise<RoutesResponse["routes"]> {
  return (
    await requestApi("get", "/model_platform/workspaces/{workspace_id}/routes", {
      path: { workspace_id: workspaceId },
      query: { project_id: projectId },
    })
  ).routes;
}

export function createModelRoute(
  workspaceId: string,
  input: CreateRouteRequest,
): Promise<ModelRoute> {
  return requestApi("post", "/model_platform/workspaces/{workspace_id}/routes", {
    path: { workspace_id: workspaceId },
    body: input,
  });
}

export function retireModelRoute(workspaceId: string, routeId: string): Promise<ModelRoute> {
  return requestApi("delete", "/model_platform/workspaces/{workspace_id}/routes/{route_id}", {
    path: { workspace_id: workspaceId, route_id: routeId },
  });
}

export function getModelRouteHealth(workspaceId: string, routeId: string): Promise<RouteHealth> {
  return requestApi("get", "/model_platform/workspaces/{workspace_id}/routes/{route_id}/health", {
    path: { workspace_id: workspaceId, route_id: routeId },
  });
}

export async function listRouteSuggestions(
  workspaceId: string,
  versionId: string,
): Promise<RouteSuggestion[]> {
  return (
    await requestApi(
      "get",
      "/model_platform/workspaces/{workspace_id}/versions/{version_id}/route_suggestions",
      { path: { workspace_id: workspaceId, version_id: versionId } },
    )
  ).suggestions;
}

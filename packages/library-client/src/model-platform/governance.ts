import type {
  BomFormat,
  ConnectionCheck,
  ModelAuditQuery,
  ModelBudget,
  ModelConnection,
  ModelInventoryItem,
  ModelPermissions,
  ModelProviderId,
  ModelsOverview,
  MyModelPermissions,
  ProviderCatalogueResponse,
  ResolveSpendRequest,
  RevocationResult,
  RevokeVersionRequest,
  SaveBudgetRequest,
  SaveModelConnectionRequest,
  SaveModelPermissionsRequest,
  SpendRequest,
  SpendSummary,
  TrainingContentSummary,
  WorkspaceAuditRecord,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "../openapi-client.js";

export function getModelsOverview(
  workspaceId: string,
  projectId?: string,
): Promise<ModelsOverview> {
  return requestApi("get", "/model_platform/workspaces/{workspace_id}/overview", {
    path: { workspace_id: workspaceId },
    query: { project_id: projectId },
  });
}

export function listModelProviders(workspaceId: string): Promise<ProviderCatalogueResponse> {
  return requestApi("get", "/model_platform/workspaces/{workspace_id}/providers", {
    path: { workspace_id: workspaceId },
  });
}

export function checkModelProvider(
  workspaceId: string,
  provider: ModelProviderId,
  input: SaveModelConnectionRequest,
): Promise<ConnectionCheck> {
  return requestApi(
    "post",
    "/model_platform/workspaces/{workspace_id}/providers/{provider_id}/check",
    { path: { workspace_id: workspaceId, provider_id: provider }, body: input },
  );
}

export function saveModelProvider(
  workspaceId: string,
  provider: ModelProviderId,
  input: SaveModelConnectionRequest,
): Promise<ModelConnection> {
  return requestApi("patch", "/model_platform/workspaces/{workspace_id}/providers/{provider_id}", {
    path: { workspace_id: workspaceId, provider_id: provider },
    body: input,
  });
}

export function deleteModelProvider(
  workspaceId: string,
  provider: ModelProviderId,
): Promise<{ deleted: boolean }> {
  return requestApi("delete", "/model_platform/workspaces/{workspace_id}/providers/{provider_id}", {
    path: { workspace_id: workspaceId, provider_id: provider },
  });
}

export function getModelPermissions(workspaceId: string): Promise<ModelPermissions> {
  return requestApi("get", "/model_platform/workspaces/{workspace_id}/permissions", {
    path: { workspace_id: workspaceId },
  });
}

export function getMyModelPermissions(workspaceId: string): Promise<MyModelPermissions> {
  return requestApi("get", "/model_platform/workspaces/{workspace_id}/permissions/me", {
    path: { workspace_id: workspaceId },
  });
}

export function saveModelPermissions(
  workspaceId: string,
  input: SaveModelPermissionsRequest,
): Promise<ModelPermissions> {
  return requestApi("patch", "/model_platform/workspaces/{workspace_id}/permissions", {
    path: { workspace_id: workspaceId },
    body: input,
  });
}

export function getModelSpend(workspaceId: string): Promise<SpendSummary> {
  return requestApi("get", "/model_platform/workspaces/{workspace_id}/spend", {
    path: { workspace_id: workspaceId },
  });
}

export function saveModelBudget(
  workspaceId: string,
  input: SaveBudgetRequest,
): Promise<ModelBudget> {
  return requestApi("patch", "/model_platform/workspaces/{workspace_id}/budgets", {
    path: { workspace_id: workspaceId },
    body: input,
  });
}

export async function deleteModelBudget(workspaceId: string, projectId?: string): Promise<void> {
  await requestApi("delete", "/model_platform/workspaces/{workspace_id}/budgets", {
    path: { workspace_id: workspaceId },
    query: { project_id: projectId },
  });
}

export async function listSpendRequests(workspaceId: string): Promise<SpendRequest[]> {
  return (
    await requestApi("get", "/model_platform/workspaces/{workspace_id}/spend_requests", {
      path: { workspace_id: workspaceId },
    })
  ).requests;
}

export function resolveSpendRequest(
  workspaceId: string,
  requestId: string,
  input: ResolveSpendRequest,
): Promise<SpendRequest> {
  return requestApi(
    "patch",
    "/model_platform/workspaces/{workspace_id}/spend_requests/{request_id}",
    { path: { workspace_id: workspaceId, request_id: requestId }, body: input },
  );
}

export async function listModelAudit(
  workspaceId: string,
  params: Partial<ModelAuditQuery> = {},
): Promise<WorkspaceAuditRecord[]> {
  return (
    await requestApi("get", "/model_platform/workspaces/{workspace_id}/audit", {
      path: { workspace_id: workspaceId },
      query: params,
    })
  ).events;
}

export function exportModelInventory(
  workspaceId: string,
): Promise<{ generatedAt: string; items: ModelInventoryItem[] }> {
  return requestApi("get", "/model_platform/workspaces/{workspace_id}/inventory", {
    path: { workspace_id: workspaceId },
  });
}

export function revokeModelVersion(
  workspaceId: string,
  versionId: string,
  input: RevokeVersionRequest,
): Promise<RevocationResult> {
  return requestApi(
    "post",
    "/model_platform/workspaces/{workspace_id}/versions/{version_id}/revoke",
    { path: { workspace_id: workspaceId, version_id: versionId }, body: input },
  );
}

export function exportModelBom(
  workspaceId: string,
  versionId: string,
  params: { format: BomFormat; routeId?: string },
): Promise<Record<string, unknown>> {
  return requestApi("get", "/model_platform/workspaces/{workspace_id}/versions/{version_id}/bom", {
    path: { workspace_id: workspaceId, version_id: versionId },
    query: {
      format: params.format,
      route_id: params.routeId,
    },
  });
}

export function exportModelCard(
  workspaceId: string,
  versionId: string,
): Promise<{ markdown: string }> {
  return requestApi("get", "/model_platform/workspaces/{workspace_id}/versions/{version_id}/card", {
    path: { workspace_id: workspaceId, version_id: versionId },
  });
}

export function exportTrainingContentSummary(
  workspaceId: string,
  versionId: string,
): Promise<TrainingContentSummary> {
  return requestApi(
    "get",
    "/model_platform/workspaces/{workspace_id}/versions/{version_id}/training_content",
    { path: { workspace_id: workspaceId, version_id: versionId } },
  );
}

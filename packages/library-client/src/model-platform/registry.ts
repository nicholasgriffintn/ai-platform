import type {
  CreateUploadRequest,
  DecisionsResponse,
  ImportAssetRequest,
  ImportBucketModelRequest,
  LibraryEntry,
  ModelAssetKind,
  ModelDecision,
  ModelDecisionState,
  ModelPolicy,
  PoliciesResponse,
  PolicyDryRunRequest,
  PolicyDryRunResult,
  RegisterUploadedModelRequest,
  RequestDecisionInput,
  ResolveDecisionInput,
  SourceSearchResult,
  UploadSession,
  UpsertPolicyRequest,
  VersionDetail,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "../openapi-client.js";

export async function searchModelSources(
  workspaceId: string,
  params: { q: string; kind: ModelAssetKind; projectId?: string; limit?: number },
): Promise<SourceSearchResult[]> {
  return (
    await requestApi("get", "/model_platform/workspaces/{workspace_id}/sources", {
      path: { workspace_id: workspaceId },
      query: {
        q: params.q,
        kind: params.kind,
        project_id: params.projectId,
        limit: params.limit,
      },
    })
  ).results;
}

export async function listModelLibrary(
  workspaceId: string,
  params: { kind?: ModelAssetKind; projectId?: string; approvedOnly?: boolean } = {},
): Promise<LibraryEntry[]> {
  return (
    await requestApi("get", "/model_platform/workspaces/{workspace_id}/library", {
      path: { workspace_id: workspaceId },
      query: {
        kind: params.kind,
        project_id: params.projectId,
        approved_only: params.approvedOnly ? "true" : undefined,
      },
    })
  ).entries;
}

export function importModelAsset(
  workspaceId: string,
  input: ImportAssetRequest,
): Promise<VersionDetail> {
  return requestApi("post", "/model_platform/workspaces/{workspace_id}/imports", {
    path: { workspace_id: workspaceId },
    body: input,
  });
}

export function importBucketModel(
  workspaceId: string,
  input: ImportBucketModelRequest,
): Promise<VersionDetail> {
  return requestApi("post", "/model_platform/workspaces/{workspace_id}/imports", {
    path: { workspace_id: workspaceId },
    body: input,
  });
}

export function createModelUpload(
  workspaceId: string,
  input: CreateUploadRequest,
): Promise<UploadSession> {
  return requestApi("post", "/model_platform/workspaces/{workspace_id}/uploads", {
    path: { workspace_id: workspaceId },
    body: input,
  });
}

export function getModelUpload(workspaceId: string, uploadId: string): Promise<UploadSession> {
  return requestApi("get", "/model_platform/workspaces/{workspace_id}/uploads/{upload_id}", {
    path: { workspace_id: workspaceId, upload_id: uploadId },
  });
}

export function uploadModelPart(
  workspaceId: string,
  uploadId: string,
  fileIndex: number,
  partNumber: number,
  bytes: Blob,
): Promise<{ partNumber: number; etag: string }> {
  return requestApi(
    "patch",
    "/model_platform/workspaces/{workspace_id}/uploads/{upload_id}/files/{file_id}/parts/{part_id}",
    {
      path: {
        workspace_id: workspaceId,
        upload_id: uploadId,
        file_id: fileIndex,
        part_id: partNumber,
      },
      headers: { "Content-Type": "application/octet-stream" },
      body: bytes,
      timeoutMs: null,
    },
  );
}

export function completeModelUpload(workspaceId: string, uploadId: string): Promise<UploadSession> {
  return requestApi("patch", "/model_platform/workspaces/{workspace_id}/uploads/{upload_id}", {
    path: { workspace_id: workspaceId, upload_id: uploadId },
    body: { status: "completed" },
  });
}

export function abortModelUpload(workspaceId: string, uploadId: string): Promise<UploadSession> {
  return requestApi("delete", "/model_platform/workspaces/{workspace_id}/uploads/{upload_id}", {
    path: { workspace_id: workspaceId, upload_id: uploadId },
  });
}

export function registerUploadedModel(
  workspaceId: string,
  input: RegisterUploadedModelRequest,
): Promise<VersionDetail> {
  return requestApi("post", "/model_platform/workspaces/{workspace_id}/versions", {
    path: { workspace_id: workspaceId },
    body: input,
  });
}

export function getModelVersion(
  workspaceId: string,
  versionId: string,
  projectId?: string,
): Promise<VersionDetail> {
  return requestApi("get", "/model_platform/workspaces/{workspace_id}/versions/{version_id}", {
    path: { workspace_id: workspaceId, version_id: versionId },
    query: { project_id: projectId },
  });
}

export function reinspectModelVersion(
  workspaceId: string,
  versionId: string,
): Promise<VersionDetail> {
  return requestApi(
    "post",
    "/model_platform/workspaces/{workspace_id}/versions/{version_id}/reinspect",
    { path: { workspace_id: workspaceId, version_id: versionId } },
  );
}

export function getModelPolicies(workspaceId: string): Promise<PoliciesResponse> {
  return requestApi("get", "/model_platform/workspaces/{workspace_id}/policies", {
    path: { workspace_id: workspaceId },
  });
}

export function saveModelPolicy(
  workspaceId: string,
  input: UpsertPolicyRequest,
): Promise<ModelPolicy> {
  return requestApi("patch", "/model_platform/workspaces/{workspace_id}/policies", {
    path: { workspace_id: workspaceId },
    body: input,
  });
}

export function dryRunModelPolicy(
  workspaceId: string,
  input: PolicyDryRunRequest,
): Promise<PolicyDryRunResult> {
  return requestApi("post", "/model_platform/workspaces/{workspace_id}/policies/dry_run", {
    path: { workspace_id: workspaceId },
    body: input,
  });
}

export async function listModelDecisions(
  workspaceId: string,
  params: { state?: ModelDecisionState; projectId?: string } = {},
): Promise<DecisionsResponse["decisions"]> {
  return (
    await requestApi("get", "/model_platform/workspaces/{workspace_id}/decisions", {
      path: { workspace_id: workspaceId },
      query: params,
    })
  ).decisions;
}

export function requestModelDecision(
  workspaceId: string,
  input: RequestDecisionInput,
): Promise<ModelDecision> {
  return requestApi("post", "/model_platform/workspaces/{workspace_id}/decisions", {
    path: { workspace_id: workspaceId },
    body: input,
  });
}

export function resolveModelDecision(
  workspaceId: string,
  decisionId: string,
  input: ResolveDecisionInput,
): Promise<ModelDecision> {
  return requestApi("patch", "/model_platform/workspaces/{workspace_id}/decisions/{decision_id}", {
    path: { workspace_id: workspaceId, decision_id: decisionId },
    body: input,
  });
}

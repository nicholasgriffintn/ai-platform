import type {
  CreateDatasetRequest,
  DatasetDetail,
  DatasetRowsResponse,
  DatasetSplit,
  DatasetSummary,
  ErasureRequest,
  ErasureResult,
  ExcludeDatasetRowsRequest,
  UploadPreview,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "../openapi-client.js";

export async function listDatasets(
  workspaceId: string,
  projectId?: string,
): Promise<DatasetSummary[]> {
  return (
    await requestApi("get", "/model_platform/workspaces/{workspace_id}/datasets", {
      path: { workspace_id: workspaceId },
      query: { project_id: projectId },
    })
  ).datasets;
}

export function createDataset(
  workspaceId: string,
  input: CreateDatasetRequest,
): Promise<DatasetSummary> {
  return requestApi("post", "/model_platform/workspaces/{workspace_id}/datasets", {
    path: { workspace_id: workspaceId },
    body: input,
  });
}

export function getDataset(workspaceId: string, versionId: string): Promise<DatasetDetail> {
  return requestApi("get", "/model_platform/workspaces/{workspace_id}/datasets/{version_id}", {
    path: { workspace_id: workspaceId, version_id: versionId },
  });
}

export function listDatasetRows(
  workspaceId: string,
  versionId: string,
  params: { split: DatasetSplit; offset: number; limit: number; flaggedOnly: boolean },
): Promise<DatasetRowsResponse> {
  return requestApi("get", "/model_platform/workspaces/{workspace_id}/datasets/{version_id}/rows", {
    path: { workspace_id: workspaceId, version_id: versionId },
    query: {
      split: params.split,
      offset: params.offset,
      limit: params.limit,
      flagged_only: params.flaggedOnly ? "true" : "false",
    },
  });
}

export function excludeDatasetRows(
  workspaceId: string,
  versionId: string,
  input: ExcludeDatasetRowsRequest,
): Promise<DatasetSummary> {
  return requestApi(
    "post",
    "/model_platform/workspaces/{workspace_id}/datasets/{version_id}/exclusions",
    { path: { workspace_id: workspaceId, version_id: versionId }, body: input },
  );
}

export function requestDatasetErasure(
  workspaceId: string,
  versionId: string,
  input: ErasureRequest,
): Promise<ErasureResult> {
  return requestApi(
    "post",
    "/model_platform/workspaces/{workspace_id}/datasets/{version_id}/erasure",
    { path: { workspace_id: workspaceId, version_id: versionId }, body: input },
  );
}

export function previewDatasetUpload(
  workspaceId: string,
  uploadId: string,
): Promise<UploadPreview> {
  return requestApi(
    "get",
    "/model_platform/workspaces/{workspace_id}/uploads/{upload_id}/preview",
    { path: { workspace_id: workspaceId, upload_id: uploadId } },
  );
}

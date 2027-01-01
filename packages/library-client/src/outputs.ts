import type {
  CouncilReview,
  CreateOutputInput,
  DocumentMetadata,
  Output,
  OutputHistoryResponse,
  OutputShare,
  OutputSummary,
  SharedOutput,
} from "@ngriffin_uk/polychat-schemas";
import { readAttachmentFilename } from "@ngriffin_uk/polychat-utility-core";

import { apiService } from "./api-service.js";
import { readBoundedTextResponse, type BoundedTextResponse } from "./bounded-response.js";
import { fetchApiOrThrow } from "./fetch-wrapper.js";
import { apiMediaUrl } from "./media-url.js";
import { requestApi } from "./openapi-client.js";

async function getHeaders(): Promise<Record<string, string>> {
  return apiService.getHeaders();
}

export async function listOutputs(
  filters: {
    projectId?: string;
    capabilityId?: string;
    kind?: string;
  } = {},
): Promise<OutputSummary[]> {
  const page = await requestApi("get", "/outputs", {
    query: {
      project_id: filters.projectId,
      capability_id: filters.capabilityId,
      kind: filters.kind,
    },
  });

  return page.data;
}

export function getOutputContentUrl(outputId: string): string {
  return apiMediaUrl(`/outputs/${encodeURIComponent(outputId)}/content`);
}

export async function getOutput(outputId: string): Promise<Output> {
  return requestApi("get", "/outputs/{output_id}", { path: { output_id: outputId } });
}

export async function getOutputHistory(outputId: string): Promise<OutputHistoryResponse> {
  return requestApi("get", "/outputs/{output_id}/revisions", { path: { output_id: outputId } });
}

export async function listOutputReviews(outputId: string): Promise<CouncilReview[]> {
  return (
    await requestApi("get", "/outputs/{output_id}/reviews", { path: { output_id: outputId } })
  ).data;
}

export async function requestOutputReview(outputId: string): Promise<CouncilReview> {
  return requestApi("post", "/outputs/{output_id}/reviews", { path: { output_id: outputId } });
}

export async function restoreOutputRevision(
  outputId: string,
  revision: number,
  expectedRevision: number,
): Promise<Output> {
  return requestApi("post", "/outputs/{output_id}/revisions/{revision_id}/restore", {
    path: { output_id: outputId, revision_id: revision },
    body: { expectedRevision },
  });
}

export async function createOutput(input: CreateOutputInput): Promise<Output> {
  return requestApi("post", "/outputs", { body: input });
}

export async function updateOutput(
  outputId: string,
  updates: { content?: Record<string, unknown>; title?: string; expectedRevision: number },
): Promise<Output> {
  return requestApi("patch", "/outputs/{output_id}", {
    path: { output_id: outputId },
    body: updates,
  });
}

export async function deleteOutput(outputId: string): Promise<void> {
  await requestApi("delete", "/outputs/{output_id}", { path: { output_id: outputId } });
}

export async function formatOutputDocument(
  outputId: string,
  prompt?: string,
): Promise<{ body: string; sourceRevision: number }> {
  return requestApi("post", "/outputs/{output_id}/format", {
    path: { output_id: outputId },
    body: prompt ? { prompt } : {},
  });
}

export async function describeOutputDocument(
  outputId: string,
  expectedRevision: number,
): Promise<{ metadata: DocumentMetadata }> {
  return requestApi("post", "/outputs/{output_id}/describe", {
    path: { output_id: outputId },
    body: { expectedRevision },
  });
}

export async function exportOutputContent(
  outputId: string,
): Promise<{ blob: Blob; filename: string | null }> {
  const response = await fetchApiOrThrow(`/outputs/${encodeURIComponent(outputId)}/content`, {
    method: "GET",
    headers: await getHeaders(),
  });

  return {
    blob: await response.blob(),
    filename: readAttachmentFilename(response.headers.get("content-disposition")),
  };
}

export async function getOutputArtifactContent(
  outputId: string,
  maxBytes = 1_000_000,
): Promise<BoundedTextResponse> {
  const response = await fetchApiOrThrow(`/outputs/${encodeURIComponent(outputId)}/content`, {
    method: "GET",
    headers: await getHeaders(),
  });

  return readBoundedTextResponse(response, maxBytes);
}

export async function createOutputShare(
  outputId: string,
  expiresAt?: string | null,
): Promise<{ share: OutputShare; token: string }> {
  return requestApi("post", "/outputs/{output_id}/shares", {
    path: { output_id: outputId },
    body: { expiresAt },
  });
}

export async function listOutputShares(outputId: string): Promise<OutputShare[]> {
  return (await requestApi("get", "/outputs/{output_id}/shares", { path: { output_id: outputId } }))
    .data;
}

export async function revokeOutputShare(outputId: string, shareId: string): Promise<void> {
  await requestApi("delete", "/outputs/{output_id}/shares/{share_id}", {
    path: { output_id: outputId, share_id: shareId },
  });
}

export async function getSharedOutput(token: string): Promise<SharedOutput> {
  return requestApi("get", "/outputs/shared/{token}", { path: { token } });
}

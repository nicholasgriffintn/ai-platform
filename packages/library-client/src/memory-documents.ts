import type {
  CreateMemoryDocumentInput,
  CreateMemoryImportInput,
  MemoryDocument,
  MemoryDocumentRevision,
  MemoryDocumentSummary,
  MemoryImportResponse,
  UpdateMemoryDocumentInput,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "./openapi-client.js";

export async function listMemoryDocuments(projectId?: string): Promise<MemoryDocumentSummary[]> {
  const page = await requestApi("get", "/memory/documents", { query: { project_id: projectId } });

  return page.data.filter((document) => "excerpt" in document);
}

export function fetchMemoryDocument(name: string, projectId?: string): Promise<MemoryDocument> {
  return requestApi("get", "/memory/documents/{document_id}", {
    path: { document_id: name },
    query: { project_id: projectId },
  });
}

export function createMemoryDocument(input: CreateMemoryDocumentInput): Promise<MemoryDocument> {
  return requestApi("post", "/memory/documents", { body: input });
}

export function updateMemoryDocument(
  name: string,
  input: UpdateMemoryDocumentInput,
): Promise<MemoryDocument> {
  return requestApi("patch", "/memory/documents/{document_id}", {
    path: { document_id: name },
    body: input,
  });
}

export async function deleteMemoryDocument(name: string, projectId?: string): Promise<void> {
  await requestApi("delete", "/memory/documents/{document_id}", {
    path: { document_id: name },
    query: { project_id: projectId },
  });
}

export async function listMemoryDocumentRevisions(
  name: string,
  projectId?: string,
): Promise<MemoryDocumentRevision[]> {
  const page = await requestApi("get", "/memory/documents/{document_id}/revisions", {
    path: { document_id: name },
    query: {
      project_id: projectId,
    },
  });

  return page.data;
}

export function importMemory(input: CreateMemoryImportInput): Promise<MemoryImportResponse> {
  return requestApi("post", "/memory/imports", { body: input });
}

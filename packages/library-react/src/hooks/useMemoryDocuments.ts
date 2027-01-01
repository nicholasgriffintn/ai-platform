import {
  createMemoryDocument,
  deleteMemoryDocument,
  fetchMemoryDocument,
  importMemory,
  listMemoryDocumentRevisions,
  listMemoryDocuments,
  updateMemoryDocument,
} from "@ngriffin_uk/polychat-library-client";
import type {
  CreateMemoryDocumentInput,
  CreateMemoryImportInput,
  MemoryDocument,
  MemoryDocumentSummary,
  MemoryImportResponse,
  UpdateMemoryDocumentInput,
} from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, queryOptions } from "@tanstack/react-query";

export const MEMORY_DOCUMENT_QUERY_KEY = "memory-documents";

export const memoryDocumentsQueryOptions = (projectId?: string) =>
  queryOptions({
    queryKey: [MEMORY_DOCUMENT_QUERY_KEY, projectId],
    queryFn: async (): Promise<MemoryDocumentSummary[]> => await listMemoryDocuments(projectId),
    staleTime: 1000 * 30,
  });

export function useMemoryDocuments(projectId?: string) {
  const invalidateKeys = [[MEMORY_DOCUMENT_QUERY_KEY, projectId]];

  const documentsQuery = useQuery(memoryDocumentsQueryOptions(projectId));

  const create = useMutation<MemoryDocument, Error, CreateMemoryDocumentInput>({
    mutationFn: (input) => createMemoryDocument(input),
    meta: { invalidates: invalidateKeys, awaitInvalidation: true },
  });

  const update = useUpdateMemoryDocument(projectId);

  const remove = useMutation<void, Error, string>({
    mutationFn: (name) => deleteMemoryDocument(name, projectId),
    meta: { invalidates: invalidateKeys, awaitInvalidation: true },
  });

  const documents: MemoryDocumentSummary[] = documentsQuery.data ?? [];

  return {
    documents,
    isLoading: documentsQuery.isLoading,
    error: documentsQuery.error,
    create,
    update,
    remove,
  };
}

export function useUpdateMemoryDocument(projectId?: string) {
  return useMutation<MemoryDocument, Error, { name: string; input: UpdateMemoryDocumentInput }>({
    mutationFn: ({ name, input }) => updateMemoryDocument(name, input),
    meta: { invalidates: [[MEMORY_DOCUMENT_QUERY_KEY, projectId]], awaitInvalidation: true },
  });
}

export const memoryDocumentQueryOptions = (name: string | undefined, projectId?: string) =>
  queryOptions<MemoryDocument>({
    queryKey: [MEMORY_DOCUMENT_QUERY_KEY, projectId, name],
    queryFn: () => fetchMemoryDocument(name ?? "", projectId),
  });

export function useMemoryDocument(name: string | undefined, projectId?: string) {
  return useQuery({ ...memoryDocumentQueryOptions(name, projectId), enabled: Boolean(name) });
}

export const memoryDocumentRevisionsQueryOptions = (name: string | undefined, projectId?: string) =>
  queryOptions({
    queryKey: [MEMORY_DOCUMENT_QUERY_KEY, projectId, name, "revisions"],
    queryFn: () => listMemoryDocumentRevisions(name ?? "", projectId),
  });

export function useMemoryDocumentRevisions(name: string | undefined, projectId?: string) {
  return useQuery({
    ...memoryDocumentRevisionsQueryOptions(name, projectId),
    enabled: Boolean(name),
  });
}

export function useImportMemory() {
  return useMutation<MemoryImportResponse, Error, CreateMemoryImportInput>({
    mutationFn: (input) => importMemory(input),
    meta: { errorToast: "Could not start the import" },
  });
}

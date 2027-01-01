import {
  addCollectionSources,
  apiService,
  createSource,
  createSourceCollection,
  createSourceCover,
  draftNotesFromMedia,
  enrichSource,
  formatSourceText,
  listSourceRevisions,
  restoreSourceRevision,
  startFolderStudio,
  updateSourceCollection,
  deleteSource,
  deleteSourceCollection,
  disablePodcastFeed,
  enablePodcastFeed,
  generatePodcast,
  getSource,
  listCollectionSources,
  listSourceCollections,
  listSources,
  listProjectContextSources,
  setProjectContextSources,
  searchProjectKnowledge,
  transcribeSource,
  listenToSource,
  updateSource,
  writeSourceNotes,
} from "@ngriffin_uk/polychat-library-client";
import {
  readSourceListen,
  readSourceMedia,
  type CreateSourceCollectionInput,
  type CreateSourceInput,
  type EnrichSourceInput,
  type FolderStudioRequest,
  type GenerateNotesFromMediaInput,
  type GeneratePodcastRequest,
  type RestoreSourceRevisionInput,
  type UpdateSourceCollectionInput,
  type UpdateSourceInput,
  type Source,
  type SourceCollectionKind,
  type SourceGenerationType,
  type SourceKind,
  type SourceSummary,
  type UploadFileType,
} from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";

import { typedMutationOptions } from "../lib/mutations/mutation-meta.js";
import { useLiveOrPoll } from "../sync/live-or-poll.js";
import { OUTPUT_QUERY_KEYS } from "./useOutputs.js";

const PROCESSING_POLL_INTERVAL = 10_000;

/** Whether a source is still being generated, or has a transcript in progress. */
export function isSourceProcessing(source: Pick<SourceSummary, "status" | "metadata">): boolean {
  return (
    source.status === "processing" ||
    readSourceMedia(source.metadata).transcript?.status === "processing" ||
    readSourceListen(source.metadata)?.status === "making"
  );
}

export const SOURCE_QUERY_KEYS = {
  all: ["sources"] as const,
  list: (
    projectId?: string,
    kind?: SourceKind,
    collectionId?: string | null,
    generation?: SourceGenerationType,
  ) => ["sources", "list", projectId, kind, collectionId, generation] as const,
  detail: (sourceId: string | null) => ["sources", "detail", sourceId] as const,
  lists: ["sources", "list"] as const,
  revisions: (sourceId: string) => ["sources", "revisions", sourceId] as const,
  collections: (projectId?: string) => ["sources", "collections", projectId] as const,
  collectionKinds: (projectId?: string, kinds?: readonly SourceCollectionKind[]) =>
    ["sources", "collections", projectId, kinds] as const,
  projectContext: (projectId: string) => ["sources", "project-context", projectId] as const,
};

export const sourcesQueryOptions = (filters: {
  projectId?: string;
  kind?: SourceKind;
  collectionId?: string | null;
  generation?: SourceGenerationType;
}) =>
  queryOptions({
    queryKey: SOURCE_QUERY_KEYS.list(
      filters.projectId,
      filters.kind,
      filters.collectionId,
      filters.generation,
    ),
    queryFn: () =>
      filters.collectionId
        ? listCollectionSources(filters.collectionId)
        : listSources({
            projectId: filters.projectId,
            kind: filters.kind,
            generation: filters.generation,
          }),
    staleTime: 1000 * 60 * 5,
  });

export function useSources(
  filters: {
    projectId?: string;
    kind?: SourceKind;
    collectionId?: string | null;
    generation?: SourceGenerationType;
  } = {},
  options: { enabled?: boolean } = {},
) {
  const liveOrPoll = useLiveOrPoll();

  return useQuery({
    ...sourcesQueryOptions(filters),
    enabled: options.enabled,
    refetchInterval: (query) =>
      liveOrPoll(
        query,
        (current) =>
          current.state.data?.some(isSourceProcessing) ? PROCESSING_POLL_INTERVAL : false,
        "source.changed",
      ),
  });
}

export const sourceQueryOptions = (sourceId: string | null) =>
  queryOptions({
    queryKey: SOURCE_QUERY_KEYS.detail(sourceId),
    queryFn: () => getSource(sourceId!),
  });

export function useSource(sourceId: string | null) {
  const liveOrPoll = useLiveOrPoll();

  return useQuery({
    ...sourceQueryOptions(sourceId),
    enabled: Boolean(sourceId),
    refetchInterval: (query) =>
      liveOrPoll(
        query,
        (current) =>
          current.state.data && isSourceProcessing(current.state.data)
            ? PROCESSING_POLL_INTERVAL
            : false,
        "source.changed",
      ),
  });
}

export const sourceCollectionsQueryOptions = (
  projectId?: string,
  kinds?: readonly SourceCollectionKind[],
) =>
  queryOptions({
    queryKey: SOURCE_QUERY_KEYS.collectionKinds(projectId, kinds),
    queryFn: () => listSourceCollections(projectId, kinds),
  });

export function useSourceCollections(
  projectId?: string,
  options: { kinds?: readonly SourceCollectionKind[] } = {},
) {
  return useQuery(sourceCollectionsQueryOptions(projectId, options.kinds));
}

export const projectKnowledgeSearchQueryOptions = (projectId: string, query: string) =>
  queryOptions({
    queryKey: ["sources", "search", projectId, query],
    queryFn: () => searchProjectKnowledge({ projectId, query, top_k: 10 }),
    staleTime: 0,
  });

export function useProjectKnowledgeSearch(projectId: string, query: string) {
  return useQuery({
    ...projectKnowledgeSearchQueryOptions(projectId, query),
    enabled: Boolean(projectId && query.trim()),
  });
}

export const projectContextSourcesQueryOptions = (projectId: string) =>
  queryOptions({
    queryKey: SOURCE_QUERY_KEYS.projectContext(projectId),
    queryFn: () => listProjectContextSources(projectId),
  });

export function useProjectContextSources(projectId: string) {
  return useQuery({ ...projectContextSourcesQueryOptions(projectId), enabled: Boolean(projectId) });
}

export function useSetProjectContextSources(projectId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (sourceIds: string[]) => setProjectContextSources(projectId, sourceIds),
    onSuccess: (sources) => {
      queryClient.setQueryData(SOURCE_QUERY_KEYS.projectContext(projectId), sources);
    },
    meta: { invalidates: [SOURCE_QUERY_KEYS.collections(projectId)] },
  });
}

export function useSourceMutations() {
  const invalidateKeys = [SOURCE_QUERY_KEYS.all];

  return {
    createSource: useMutation({
      mutationFn: (input: CreateSourceInput) => createSource(input),
      meta: { invalidates: invalidateKeys, awaitInvalidation: true },
    }),
    renameSource: useMutation({
      mutationFn: ({ sourceId, title }: { sourceId: string; title: string }) =>
        updateSource(sourceId, { title }),
      meta: { invalidates: invalidateKeys, awaitInvalidation: true },
    }),
    deleteSource: useMutation({
      mutationFn: deleteSource,
      meta: { invalidates: invalidateKeys, awaitInvalidation: true },
    }),
    createCollection: useMutation({
      mutationFn: (input: CreateSourceCollectionInput) => createSourceCollection(input),
      meta: { invalidates: invalidateKeys, awaitInvalidation: true },
    }),
    deleteCollection: useMutation({
      mutationFn: deleteSourceCollection,
      meta: { invalidates: invalidateKeys, awaitInvalidation: true },
    }),
    addToCollection: useMutation({
      mutationFn: ({ collectionId, sourceId }: { collectionId: string; sourceId: string }) =>
        addCollectionSources(collectionId, [sourceId]),
      meta: { invalidates: invalidateKeys, awaitInvalidation: true },
    }),
    uploadFile: useMutation({
      mutationFn: ({
        file,
        fileType,
        projectId,
      }: {
        file: File;
        fileType: UploadFileType;
        projectId?: string;
      }) => apiService.uploadFile(file, fileType, { projectId }),
      meta: { invalidates: invalidateKeys, awaitInvalidation: true },
    }),
  };
}

export function useSourceMediaActions(sourceId: string) {
  const queryClient = useQueryClient();
  const onSuccess = (source: Source) => {
    queryClient.setQueryData(SOURCE_QUERY_KEYS.detail(source.id), source);
  };

  const meta = { invalidates: [SOURCE_QUERY_KEYS.all] };

  return {
    transcribe: useMutation({ mutationFn: () => transcribeSource(sourceId), onSuccess, meta }),
    listen: useMutation({ mutationFn: () => listenToSource(sourceId), onSuccess, meta }),
    writeNotes: useMutation({
      mutationFn: (speakers?: Record<string, string>) => writeSourceNotes(sourceId, speakers),
      onSuccess,
      meta,
    }),
    createCover: useMutation({
      mutationFn: (prompt?: string) => createSourceCover(sourceId, prompt),
      onSuccess,
      meta,
    }),
  };
}

export function useGeneratePodcast() {
  return useMutation({
    mutationFn: (input: GeneratePodcastRequest) => generatePodcast(input),
    meta: { invalidates: [SOURCE_QUERY_KEYS.all], awaitInvalidation: true },
  });
}

export function usePodcastFeed() {
  const invalidateKeys = [SOURCE_QUERY_KEYS.all];

  return {
    enable: useMutation({
      mutationFn: enablePodcastFeed,
      meta: { invalidates: invalidateKeys, awaitInvalidation: true },
    }),
    disable: useMutation({
      mutationFn: disablePodcastFeed,
      meta: { invalidates: invalidateKeys, awaitInvalidation: true },
    }),
  };
}

export const sourceRevisionsQueryOptions = (sourceId: string) =>
  queryOptions({
    queryKey: SOURCE_QUERY_KEYS.revisions(sourceId),
    queryFn: () => listSourceRevisions(sourceId),
  });

export function useSourceRevisions(sourceId: string, options: { enabled?: boolean } = {}) {
  return useQuery({ ...sourceRevisionsQueryOptions(sourceId), enabled: options.enabled });
}

export function useSourceEditing(sourceId: string) {
  const queryClient = useQueryClient();
  const onSaved = (source: Source) => {
    queryClient.setQueryData(SOURCE_QUERY_KEYS.detail(source.id), source);
  };

  const savedKeys = [SOURCE_QUERY_KEYS.lists, SOURCE_QUERY_KEYS.revisions(sourceId)];

  return {
    save: useMutation({
      mutationFn: (input: UpdateSourceInput) => updateSource(sourceId, input),
      onSuccess: onSaved,
      meta: { invalidates: savedKeys },
    }),
    restore: useMutation({
      mutationFn: (input: RestoreSourceRevisionInput) => restoreSourceRevision(sourceId, input),
      onSuccess: onSaved,
      meta: { errorToast: "That version didn't come back", invalidates: savedKeys },
    }),
    format: useMutation({
      mutationFn: (prompt?: string) => formatSourceText(sourceId, prompt),
      meta: { errorToast: "Poly couldn't rework this note" },
    }),
  };
}

export function useDraftNotesFromMedia() {
  return useMutation({
    mutationFn: (input: GenerateNotesFromMediaInput) => draftNotesFromMedia(input),
    meta: { errorToast: () => ({ message: "Poly couldn't make notes from that link" }) },
  });
}

export function useEnrichSource(sourceId: string) {
  const queryClient = useQueryClient();

  return useMutation(
    typedMutationOptions({
      mutationFn: (input: EnrichSourceInput) => enrichSource(sourceId, input),
      onSuccess: (source: Source) => {
        queryClient.setQueryData(SOURCE_QUERY_KEYS.detail(source.id), source);
      },
      meta: {
        invalidates: (_variables, source: Source) => [
          SOURCE_QUERY_KEYS.lists,
          ["knowledge", "document", source.id],
        ],
      },
    }),
  );
}

export function useFolderActions(folderId: string) {
  return {
    update: useMutation({
      mutationFn: (input: UpdateSourceCollectionInput) => updateSourceCollection(folderId, input),
      meta: {
        errorToast: "That didn't change",
        invalidates: [SOURCE_QUERY_KEYS.all],
        awaitInvalidation: true,
      },
    }),
    studio: useMutation({
      mutationFn: (input: FolderStudioRequest) => startFolderStudio(folderId, input),
      meta: {
        errorToast: "The report didn't start",
        invalidates: [SOURCE_QUERY_KEYS.all, OUTPUT_QUERY_KEYS.all],
      },
    }),
  };
}

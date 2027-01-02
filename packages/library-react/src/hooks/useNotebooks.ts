import {
  addNotebookSources,
  CHATS_QUERY_KEY,
  createNotebook,
  createNotebookNote,
  deleteNotebook,
  exportOutputContent,
  getNotebookSceneImage,
  getNotebook,
  getStudyProgress,
  listNotebooks,
  promoteNotebookNote,
  removeNotebookSource,
  researchForNotebook,
  saveStudyProgress,
  startNotebookStudio,
  updateNotebook,
} from "@ngriffin_uk/polychat-library-client";
import type {
  CreateNotebookInput,
  CreateNotebookNoteInput,
  LinkNotebookSourcesInput,
  NotebookDetail,
  NotebookResearchInput,
  NotebookStudioRequestInput,
  StudyProgress,
  UpdateNotebookInput,
} from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";

import { typedMutationOptions } from "../lib/mutations/mutation-meta.js";
import { hasPendingNotebookWork } from "../lib/notebooks.js";

export const NOTEBOOKS_QUERY_KEY = "notebooks";
const PENDING_POLL_INTERVAL = 5_000;
const EMPTY_SCENE_IMAGES: (Blob | null)[] = [];

export const notebookQueryKeys = {
  list: (projectId?: string) => [NOTEBOOKS_QUERY_KEY, "list", projectId ?? "personal"] as const,
  detail: (notebookId: string) => [NOTEBOOKS_QUERY_KEY, "detail", notebookId] as const,
  progress: (notebookId: string, outputId: string) =>
    [NOTEBOOKS_QUERY_KEY, "progress", notebookId, outputId] as const,
};

export const notebooksQueryOptions = (projectId?: string) =>
  queryOptions({
    queryKey: notebookQueryKeys.list(projectId),
    queryFn: () => listNotebooks(projectId),
  });

export function useNotebooks(projectId?: string, enabled = true) {
  return useQuery({ ...notebooksQueryOptions(projectId), enabled });
}

export function useCreateNotebook() {
  return useMutation({
    mutationFn: (input: CreateNotebookInput) => createNotebook(input),
    meta: {
      errorToast: "That notebook could not be created",
      invalidates: [[NOTEBOOKS_QUERY_KEY, "list"], ["conversation-organisation"]],
      awaitInvalidation: true,
    },
  });
}

export function useDeleteNotebook() {
  return useMutation({
    mutationFn: (notebookId: string) => deleteNotebook(notebookId),
    meta: {
      errorToast: "That notebook could not be deleted",
      invalidates: [
        [NOTEBOOKS_QUERY_KEY, "list"],
        [CHATS_QUERY_KEY],
        ["conversation-organisation"],
        ["global-search"],
      ],
    },
  });
}

export const notebookQueryOptions = (notebookId: string) =>
  queryOptions({
    queryKey: notebookQueryKeys.detail(notebookId),
    queryFn: () => getNotebook(notebookId),
  });

export function useNotebook(notebookId: string) {
  return useQuery({
    ...notebookQueryOptions(notebookId),
    enabled: Boolean(notebookId),
    refetchInterval: (query) =>
      query.state.data && hasPendingNotebookWork(query.state.data) ? PENDING_POLL_INTERVAL : false,
  });
}

export function useNotebookActions(notebookId: string) {
  const queryClient = useQueryClient();
  const detailKey = notebookQueryKeys.detail(notebookId);
  const store = (detail: NotebookDetail) => queryClient.setQueryData(detailKey, detail);
  const refreshKeys = [[NOTEBOOKS_QUERY_KEY]];

  const update = useMutation({
    mutationFn: (input: UpdateNotebookInput) => updateNotebook(notebookId, input),
    meta: {
      errorToast: "Those settings did not save",
      invalidates: refreshKeys,
      awaitInvalidation: true,
    },
  });
  const addSources = useMutation({
    mutationFn: (input: LinkNotebookSourcesInput) => addNotebookSources(notebookId, input),
    onSuccess: store,
  });
  const removeSource = useMutation({
    mutationFn: (sourceId: string) => removeNotebookSource(notebookId, sourceId),
    onSuccess: store,
    meta: { errorToast: "That source could not be removed" },
  });
  const addNote = useMutation({
    mutationFn: (input: CreateNotebookNoteInput) => createNotebookNote(notebookId, input),
    meta: { invalidates: refreshKeys, awaitInvalidation: true },
  });
  const promoteNote = useMutation({
    mutationFn: (noteId: string) => promoteNotebookNote(notebookId, noteId),
    onSuccess: store,
    meta: { errorToast: "That note could not become a source" },
  });
  const research = useMutation(
    typedMutationOptions({
      mutationFn: (input: NotebookResearchInput) => researchForNotebook(notebookId, input),
      meta: {
        errorToast: "The search did not come back",
        invalidates: (_input, response) => (response.depth === "deep" ? refreshKeys : []),
        awaitInvalidation: true,
      },
    }),
  );
  const studio = useMutation({
    mutationFn: (input: NotebookStudioRequestInput) => startNotebookStudio(notebookId, input),
    meta: {
      errorToast: "That could not be started",
      invalidates: refreshKeys,
      awaitInvalidation: true,
    },
  });

  return { update, addSources, removeSource, addNote, promoteNote, research, studio };
}

export const studyProgressQueryOptions = (notebookId: string, outputId: string) =>
  queryOptions({
    queryKey: notebookQueryKeys.progress(notebookId, outputId),
    queryFn: () => getStudyProgress(notebookId, outputId),
  });

export function useStudyProgress(notebookId: string, outputId: string) {
  const queryClient = useQueryClient();
  const progressQuery = studyProgressQueryOptions(notebookId, outputId);
  const query = useQuery({
    ...progressQuery,
    enabled: Boolean(notebookId && outputId),
  });
  const save = useMutation({
    mutationFn: (progress: StudyProgress) => saveStudyProgress(notebookId, outputId, progress),
    onMutate: (progress) => queryClient.setQueryData(progressQuery.queryKey, progress),
  });

  return { query, save };
}

interface VideoOverviewMediaParams {
  notebookId: string;
  outputId: string;
  sceneHasImage: readonly boolean[];
  hasNarration: boolean;
}

export const videoOverviewMediaQueryOptions = ({
  notebookId,
  outputId,
  sceneHasImage,
  hasNarration,
}: VideoOverviewMediaParams) =>
  queryOptions({
    queryKey: [NOTEBOOKS_QUERY_KEY, "video-media", outputId, sceneHasImage.join(","), hasNarration],
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async () => {
      const [narration, sceneImages] = await Promise.all([
        hasNarration
          ? exportOutputContent(outputId).then((file) => file.blob)
          : Promise.resolve(null),
        Promise.all(
          sceneHasImage.map((hasImage, index) =>
            hasImage
              ? getNotebookSceneImage(notebookId, outputId, index).catch(() => null)
              : Promise.resolve(null),
          ),
        ),
      ]);

      return { narration, sceneImages };
    },
  });

export function useVideoOverviewMedia(params: VideoOverviewMediaParams) {
  const query = useQuery({
    ...videoOverviewMediaQueryOptions(params),
    enabled: Boolean(params.notebookId && params.outputId),
  });

  return {
    narration: query.data?.narration ?? null,
    sceneImages: query.data?.sceneImages ?? EMPTY_SCENE_IMAGES,
    isLoading: query.isLoading,
  };
}

export type NotebookActions = ReturnType<typeof useNotebookActions>;

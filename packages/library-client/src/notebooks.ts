import type {
  CreateNotebookInput,
  CreateNotebookNoteInput,
  LinkNotebookSourcesInput,
  Notebook,
  NotebookDetail,
  NotebookResearchInput,
  NotebookResearchResponse,
  NotebookStudioRequestInput,
  NotebookStudioResponse,
  SourceSummary,
  StudyProgress,
  UpdateNotebookInput,
} from "@ngriffin_uk/polychat-schemas";

import { listApiItems, requestApi, requestApiBlob } from "./openapi-client.js";

export function listNotebooks(projectId?: string): Promise<Notebook[]> {
  return listApiItems("/notebooks", { query: { project_id: projectId } });
}

export function getNotebook(notebookId: string): Promise<NotebookDetail> {
  return requestApi("get", "/notebooks/{notebook_id}", { path: { notebook_id: notebookId } });
}

export function createNotebook(input: CreateNotebookInput): Promise<Notebook> {
  return requestApi("post", "/notebooks", { body: input });
}

export function updateNotebook(notebookId: string, input: UpdateNotebookInput): Promise<Notebook> {
  return requestApi("patch", "/notebooks/{notebook_id}", {
    path: { notebook_id: notebookId },
    body: input,
  });
}

export function deleteNotebook(notebookId: string): Promise<void> {
  return requestApi("delete", "/notebooks/{notebook_id}", {
    path: { notebook_id: notebookId },
  }).then(() => undefined);
}

export function addNotebookSources(
  notebookId: string,
  input: LinkNotebookSourcesInput,
): Promise<NotebookDetail> {
  return requestApi("post", "/notebooks/{notebook_id}/sources", {
    path: { notebook_id: notebookId },
    body: input,
    timeoutMs: null,
  });
}

export function removeNotebookSource(
  notebookId: string,
  sourceId: string,
): Promise<NotebookDetail> {
  return requestApi("delete", "/notebooks/{notebook_id}/sources/{source_id}", {
    path: { notebook_id: notebookId, source_id: sourceId },
  });
}

export function createNotebookNote(
  notebookId: string,
  input: CreateNotebookNoteInput,
): Promise<SourceSummary> {
  return requestApi("post", "/notebooks/{notebook_id}/notes", {
    path: { notebook_id: notebookId },
    body: input,
  });
}

export function promoteNotebookNote(notebookId: string, noteId: string): Promise<NotebookDetail> {
  return requestApi("post", "/notebooks/{notebook_id}/notes/{note_id}/promote", {
    path: { notebook_id: notebookId, note_id: noteId },
  });
}

export function researchForNotebook(
  notebookId: string,
  input: NotebookResearchInput,
): Promise<NotebookResearchResponse> {
  return requestApi("post", "/notebooks/{notebook_id}/research", {
    path: { notebook_id: notebookId },
    body: input,
    timeoutMs: null,
  });
}

export function startNotebookStudio(
  notebookId: string,
  input: NotebookStudioRequestInput,
): Promise<NotebookStudioResponse> {
  return requestApi("post", "/notebooks/{notebook_id}/studio", {
    path: { notebook_id: notebookId },
    body: input,
    timeoutMs: null,
  });
}

export function getStudyProgress(notebookId: string, outputId: string): Promise<StudyProgress> {
  return requestApi("get", "/notebooks/{notebook_id}/outputs/{output_id}/progress", {
    path: { notebook_id: notebookId, output_id: outputId },
  });
}

export function saveStudyProgress(
  notebookId: string,
  outputId: string,
  progress: StudyProgress,
): Promise<StudyProgress> {
  return requestApi("patch", "/notebooks/{notebook_id}/outputs/{output_id}/progress", {
    path: { notebook_id: notebookId, output_id: outputId },
    body: progress,
  });
}

export function getNotebookSceneImage(
  notebookId: string,
  outputId: string,
  index: number,
): Promise<Blob> {
  return requestApiBlob("/notebooks/{notebook_id}/outputs/{output_id}/scenes/{scene_index}", {
    path: { notebook_id: notebookId, output_id: outputId, scene_index: index },
  });
}

import type {
  CreateSourceCollectionInput,
  CreateSourceInput,
  GeneratePodcastRequest,
  OutputSummary,
  Source,
  SourceCollection,
  SourceCollectionKind,
  SourceGenerationType,
  SourceKind,
  SourceSummary,
  UpdateSourceInput,
  ProjectKnowledgeSearchQuery,
  ProjectKnowledgeSearchResponse,
  KnowledgeSync,
  CreateKnowledgeSync,
  UpdateKnowledgeSync,
  KnowledgeDescriptorSummary,
  KnowledgeDocumentControls,
  KnowledgeDocumentState,
  KnowledgeSettings,
  UpdateKnowledgeSettings,
  EnrichSourceInput,
  FolderStudioRequest,
  GenerateNotesFromMediaInput,
  NotebookStudioResponse,
  RestoreSourceRevisionInput,
  SourceRevision,
  UpdateSourceCollectionInput,
} from "@ngriffin_uk/polychat-schemas";

import { apiMediaUrl } from "./media-url.js";
import { requestApi } from "./openapi-client.js";

export interface SourceListFilters {
  projectId?: string;
  kind?: SourceKind;
  generation?: SourceGenerationType;
}

function sourcePath(sourceId: string, suffix = ""): string {
  return `/sources/${encodeURIComponent(sourceId)}${suffix}`;
}

export function getSourceContentUrl(sourceId: string): string {
  return apiMediaUrl(sourcePath(sourceId, "/content"));
}

export function getSourceCoverUrl(sourceId: string): string {
  return apiMediaUrl(sourcePath(sourceId, "/cover"));
}

export async function listSources(filters: SourceListFilters = {}): Promise<SourceSummary[]> {
  const page = await requestApi("get", "/sources", {
    query: {
      project_id: filters.projectId,
      kind: filters.kind,
      generation: filters.generation,
    },
  });

  return page.data;
}

export async function getSource(sourceId: string): Promise<Source> {
  return requestApi("get", "/sources/{source_id}", { path: { source_id: sourceId } });
}

export async function transcribeSource(sourceId: string): Promise<Source> {
  return requestApi("post", "/sources/{source_id}/transcribe", {
    path: { source_id: sourceId },
  });
}

export async function listenToSource(sourceId: string): Promise<Source> {
  return requestApi("post", "/sources/{source_id}/listen", {
    path: { source_id: sourceId },
  });
}

export function getSourceListenPassageUrl(sourceId: string, passage: number): string {
  return apiMediaUrl(sourcePath(sourceId, `/listen/${passage}`));
}

export async function writeSourceNotes(
  sourceId: string,
  speakers?: Record<string, string>,
): Promise<Source> {
  return requestApi("post", "/sources/{source_id}/notes", {
    path: { source_id: sourceId },
    body: speakers ? { speakers } : {},
    timeoutMs: null,
  });
}

export async function createSourceCover(sourceId: string, prompt?: string): Promise<Source> {
  return requestApi("post", "/sources/{source_id}/cover", {
    path: { source_id: sourceId },
    body: prompt ? { prompt } : {},
    timeoutMs: null,
  });
}

export async function generatePodcast(input: GeneratePodcastRequest): Promise<Source> {
  return requestApi("post", "/sources/podcasts", { body: input });
}

export async function enablePodcastFeed(collectionId: string): Promise<{ url: string }> {
  return requestApi("post", "/sources/collections/{collection_id}/feed", {
    path: { collection_id: collectionId },
  });
}

export async function disablePodcastFeed(collectionId: string): Promise<void> {
  await requestApi("delete", "/sources/collections/{collection_id}/feed", {
    path: { collection_id: collectionId },
  });
}

export async function listKnowledgeSyncs(
  target: { projectId: string } | { notebookId: string } | { library: true },
): Promise<KnowledgeSync[]> {
  const page = await requestApi("get", "/sources/knowledge_syncs", {
    query: {
      project_id: "projectId" in target ? target.projectId : undefined,
      notebook_id: "notebookId" in target ? target.notebookId : undefined,
    },
  });

  return page.data;
}

export async function createKnowledgeSync(input: CreateKnowledgeSync): Promise<KnowledgeSync> {
  return requestApi("post", "/sources/knowledge_syncs", { body: input });
}

export async function controlKnowledgeSync(
  id: string,
  input: UpdateKnowledgeSync,
): Promise<KnowledgeSync> {
  return requestApi("patch", "/sources/knowledge_syncs/{sync_id}", {
    path: { sync_id: id },
    body: input,
  });
}

export async function deleteKnowledgeSync(id: string): Promise<void> {
  await requestApi("delete", "/sources/knowledge_syncs/{sync_id}", { path: { sync_id: id } });
}

export function searchProjectKnowledge(
  input: Omit<ProjectKnowledgeSearchQuery, "resourceTypes"> & {
    resourceTypes?: Array<"source" | "output">;
  },
): Promise<ProjectKnowledgeSearchResponse> {
  return requestApi("get", "/sources/search", {
    query: {
      project_id: input.projectId,
      query: input.query,
      top_k: input.top_k,
      kinds: input.kinds,
      resource_types: input.resourceTypes,
      origins: input.origins,
      providers: input.providers,
      collection_ids: input.collectionIds,
      sync_ids: input.syncIds,
      since: input.since,
      until: input.until,
      include_external: input.includeExternal ? "true" : undefined,
    },
  });
}

export async function createSource(input: CreateSourceInput): Promise<Source> {
  return requestApi("post", "/sources", { body: input });
}

export async function updateSource(sourceId: string, input: UpdateSourceInput): Promise<Source> {
  return requestApi("patch", "/sources/{source_id}", {
    path: { source_id: sourceId },
    body: input,
  });
}

export async function listSourceRevisions(sourceId: string): Promise<SourceRevision[]> {
  return (
    await requestApi("get", "/sources/{source_id}/revisions", { path: { source_id: sourceId } })
  ).data;
}

export async function restoreSourceRevision(
  sourceId: string,
  input: RestoreSourceRevisionInput,
): Promise<Source> {
  return requestApi("post", "/sources/{source_id}/restore", {
    path: { source_id: sourceId },
    body: input,
  });
}

export async function formatSourceText(sourceId: string, prompt?: string): Promise<string> {
  return (
    await requestApi("post", "/sources/{source_id}/format", {
      path: { source_id: sourceId },
      body: prompt ? { prompt } : {},
      timeoutMs: null,
    })
  ).content;
}

export async function draftNotesFromMedia(
  input: GenerateNotesFromMediaInput,
): Promise<{ content: string }> {
  return requestApi("post", "/sources/media_notes", { body: input, timeoutMs: null });
}

export async function enrichSource(sourceId: string, input: EnrichSourceInput): Promise<Source> {
  return requestApi("post", "/sources/{source_id}/knowledge/enrich", {
    path: { source_id: sourceId },
    body: input,
    timeoutMs: null,
  });
}

export async function deleteSource(sourceId: string): Promise<void> {
  await requestApi("delete", "/sources/{source_id}", { path: { source_id: sourceId } });
}

export async function listSourceCollections(
  projectId?: string,
  kinds?: readonly SourceCollectionKind[],
): Promise<SourceCollection[]> {
  return (
    await requestApi("get", "/sources/collections", {
      query: {
        project_id: projectId,
        kinds: kinds && [...kinds],
      },
    })
  ).data;
}

export async function createSourceCollection(
  input: CreateSourceCollectionInput,
): Promise<SourceCollection> {
  return requestApi("post", "/sources/collections", { body: input });
}

export async function updateSourceCollection(
  collectionId: string,
  input: UpdateSourceCollectionInput,
): Promise<SourceCollection> {
  return requestApi("patch", "/sources/collections/{collection_id}", {
    path: { collection_id: collectionId },
    body: input,
  });
}

export async function startFolderStudio(
  collectionId: string,
  input: FolderStudioRequest,
): Promise<NotebookStudioResponse> {
  return requestApi("post", "/sources/collections/{collection_id}/studio", {
    path: { collection_id: collectionId },
    body: input,
  });
}

export async function deleteSourceCollection(collectionId: string): Promise<void> {
  await requestApi("delete", "/sources/collections/{collection_id}", {
    path: { collection_id: collectionId },
  });
}

export async function listCollectionSources(collectionId: string): Promise<SourceSummary[]> {
  return (
    await requestApi("get", "/sources/collections/{collection_id}/sources", {
      path: { collection_id: collectionId },
    })
  ).data;
}

export async function addCollectionSources(
  collectionId: string,
  sourceIds: string[],
): Promise<void> {
  await requestApi("post", "/sources/collections/{collection_id}/sources", {
    path: { collection_id: collectionId },
    body: { sourceIds },
  });
}

export async function listCollectionOutputs(collectionId: string): Promise<OutputSummary[]> {
  return (
    await requestApi("get", "/sources/collections/{collection_id}/outputs", {
      path: { collection_id: collectionId },
    })
  ).data;
}

export async function addCollectionOutputs(
  collectionId: string,
  outputIds: string[],
): Promise<void> {
  await requestApi("post", "/sources/collections/{collection_id}/outputs", {
    path: { collection_id: collectionId },
    body: { outputIds },
  });
}

export async function listProjectContextSources(projectId: string): Promise<SourceSummary[]> {
  return (
    await requestApi("get", "/sources", { query: { project_id: projectId, scope: "context" } })
  ).data;
}

export async function listProjectConversationSources(projectId: string): Promise<Source[]> {
  return (
    await requestApi("get", "/sources", { query: { project_id: projectId, scope: "conversation" } })
  ).data.filter((source) => "content" in source);
}

export async function setProjectContextSources(
  projectId: string,
  sourceIds: string[],
): Promise<SourceSummary[]> {
  return (
    await requestApi("patch", "/sources/project_context", {
      body: { project_id: projectId, sourceIds },
    })
  ).data;
}

export async function getKnowledgeDocumentState(sourceId: string): Promise<KnowledgeDocumentState> {
  return requestApi("get", "/sources/{source_id}/knowledge", { path: { source_id: sourceId } });
}

export async function setKnowledgeDocumentControls(
  sourceId: string,
  controls: KnowledgeDocumentControls,
): Promise<KnowledgeDocumentState> {
  return requestApi("patch", "/sources/{source_id}/knowledge", {
    path: { source_id: sourceId },
    body: controls,
  });
}

export async function reprocessKnowledgeDocument(
  sourceId: string,
): Promise<KnowledgeDocumentState> {
  return requestApi("post", "/sources/{source_id}/knowledge/reprocess", {
    path: { source_id: sourceId },
  });
}

export async function listKnowledgeDescriptors(
  provider?: string,
): Promise<KnowledgeDescriptorSummary[]> {
  return (await requestApi("get", "/sources/knowledge_descriptors", { query: { provider } })).data;
}

export function getKnowledgeSettings(projectId?: string): Promise<KnowledgeSettings> {
  return requestApi("get", "/sources/knowledge_settings", { query: { project_id: projectId } });
}

export async function updateKnowledgeSettings(
  input: UpdateKnowledgeSettings,
): Promise<KnowledgeSettings> {
  return requestApi("patch", "/sources/knowledge_settings", { body: input });
}

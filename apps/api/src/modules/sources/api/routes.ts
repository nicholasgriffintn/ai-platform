import {
  deletedResponseSchema,
  studioModelListSchema,
  listSchema,
  replicateModelSchema,
  addCollectionOutputsSchema,
  addCollectionSourcesSchema,
  createSourceCoverSchema,
  drawingSchema,
  enablePodcastFeedResponseSchema,
  generatePodcastSchema,
  generateSourceMediaSchema,
  guessDrawingSchema,
  listPageOf,
  sourceGenerationRejectionSchema,
  summariseSourceSchema,
  createKnowledgeSyncSchema,
  createSourceCollectionSchema,
  createSourceSchema,
  knowledgeSyncListQuerySchema,
  knowledgeSyncListSchema,
  knowledgeSyncSchema,
  outputListResponseSchema,
  projectKnowledgeSearchResponseSchema,
  setProjectContextSourcesSchema,
  sourceCollectionListQuerySchema,
  sourceCollectionListResponseSchema,
  sourceCollectionSchema,
  sourceListQuerySchema,
  scopedSourceListResponseSchema,
  sourceListResponseSchema,
  sourceSchema,
  knowledgeSearchQuerySchema,
  knowledgeDescriptorListSchema,
  knowledgeDocumentControlsSchema,
  knowledgeDocumentStateSchema,
  knowledgeSettingsQuerySchema,
  knowledgeSettingsSchema,
  updateKnowledgeSettingsSchema,
  updateKnowledgeSyncSchema,
  updateSourceSchema,
  sourceListenPassageParamsSchema,
  enrichSourceSchema,
  folderStudioRequestSchema,
  formatSourceResponseSchema,
  formatSourceSchema,
  generateNotesFromMediaResponseSchema,
  generateNotesFromMediaSchema,
  notebookStudioResponseSchema,
  restoreSourceRevisionSchema,
  sourceRevisionListSchema,
  createDocumentCommentSchema,
  documentCommentListQuerySchema,
  documentCommentListSchema,
  documentCommentSchema,
  resolveDocumentThreadSchema,
  updateSourceCollectionSchema,
} from "@ngriffin_uk/polychat-schemas";
import { Hono } from "hono";
import z from "zod/v4";

import { defineResource, defineSingleton } from "~/infrastructure/http/resource";
import { getPrivateFileResponse, readPrivateFile } from "~/infrastructure/storage/read-resource";
import {
  createDocumentComment,
  listDocumentComments,
  resolveDocumentThread,
} from "~/modules/documents/application/comments";
import {
  reprocessKnowledgeDocument,
  setKnowledgeDocumentControls,
} from "~/modules/knowledge/application/control/controls";
import { listKnowledgeDescriptors } from "~/modules/knowledge/application/control/descriptors";
import { enrichKnowledgeDocument } from "~/modules/knowledge/application/control/enrich";
import {
  getKnowledgeSettings,
  updateKnowledgeSettings,
} from "~/modules/knowledge/application/control/settings";
import { getKnowledgeDocumentState } from "~/modules/knowledge/application/control/state";
import { fileKnowledgeSource } from "~/modules/knowledge/application/intake/file";
import { searchProjectKnowledge } from "~/modules/knowledge/application/query/search";
import {
  controlKnowledgeSync,
  deleteKnowledgeSync,
  createKnowledgeSync,
  listKnowledgeSyncs,
} from "~/modules/knowledge/application/syncs/syncs";
import { startFolderStudio } from "~/modules/notebooks/application/studio/folder";
import { addCollectionOutputs, listCollectionOutputs } from "~/modules/outputs/application/folders";
import { startSourceGeneration } from "~/modules/sources/application/generation";
import { paintDrawing } from "~/modules/sources/application/generation/drawing/create";
import { guessDrawingFromImage } from "~/modules/sources/application/generation/drawing/guess";
import { listReplicateModels } from "~/modules/sources/application/generation/replicate-models";
import { listCanvasModels } from "~/modules/sources/application/generation/studio/list-models";
import {
  createSourceCover,
  readSourceCoverObject,
} from "~/modules/sources/application/media/cover";
import {
  readSourceListenAudio,
  startSourceListen,
} from "~/modules/sources/application/media/listen";
import { summariseSource } from "~/modules/sources/application/media/notes";
import { startSourceTranscription } from "~/modules/sources/application/media/transcribe";
import {
  disablePodcastFeed,
  enablePodcastFeed,
  readPodcastFeed,
  readPodcastFeedFile,
} from "~/modules/sources/application/podcasts/feed";
import { startPodcastGeneration } from "~/modules/sources/application/podcasts/generate";
import {
  listSourceRevisions,
  restoreSourceRevision,
} from "~/modules/sources/application/revisions";
import {
  addCollectionSources,
  createSourceCollection,
  deleteSource,
  deleteSourceCollection,
  getSource,
  listCollectionSources,
  listProjectContextSources,
  listProjectConversationSources,
  listSourceCollections,
  listSources,
  requireSourceAccess,
  setProjectContextSources,
  updateSource,
  updateSourceCollection,
} from "~/modules/sources/application/sources";
import { draftNotesFromMedia, formatSourceText } from "~/modules/sources/application/writing";

const app = new Hono();
const sourceParamsSchema = z.object({ source_id: z.string().min(1) });
const collectionParamsSchema = z.object({ collection_id: z.string().min(1) });
const syncParamsSchema = z.object({ sync_id: z.string().min(1) });
const knowledgeDescriptorListQuerySchema = z.object({ provider: z.string().min(1).optional() });
const projectQuerySchema = z.object({ project_id: z.string().min(1).optional() });
const createSourceRequestSchema = createSourceSchema.omit({ file: true });
const feedParamsSchema = z.object({ token: z.string().min(32) });
const feedFileParamsSchema = feedParamsSchema.extend({ source_id: z.string().min(1) });
const studioModelsQuerySchema = z.object({ mode: z.enum(["image", "video"]).default("image") });
const startedGenerationsSchema = z.object({
  sources: z.array(sourceSchema),
  rejected: z.array(sourceGenerationRejectionSchema),
});

function publicBaseUrl(env: { API_BASE_URL?: string }, requestUrl: string): string {
  return env.API_BASE_URL || new URL(requestUrl).origin;
}

defineSingleton(app, { path: "/project_context", tags: ["sources"] }, (projectContext) => {
  projectContext.update({
    auth: true,
    summary: "Set a project's context sources",
    bodySchema: setProjectContextSourcesSchema,
    responses: { 200: { description: "Context sources", schema: sourceListResponseSchema } },
    handler: ({ body, serviceContext, user }) =>
      setProjectContextSources(serviceContext, user.id, body.project_id, body.sourceIds),
  });
});

defineSingleton(app, { path: "/knowledge_settings", tags: ["sources"] }, (settings) => {
  settings
    .read({
      auth: true,
      summary: "Read knowledge settings",
      description:
        "Which enrichers run on new documents in your library or a project, and which connected knowledge bases are searched alongside it.",
      querySchema: knowledgeSettingsQuerySchema,
      responses: { 200: { description: "Knowledge settings", schema: knowledgeSettingsSchema } },
      handler: ({ query, serviceContext }) =>
        getKnowledgeSettings(serviceContext, query.project_id),
    })
    .update({
      auth: true,
      summary: "Change knowledge settings",
      bodySchema: updateKnowledgeSettingsSchema,
      responses: { 200: { description: "Knowledge settings", schema: knowledgeSettingsSchema } },
      handler: ({ body, serviceContext }) => updateKnowledgeSettings(serviceContext, body),
    });
});

defineResource(app, { idParam: "source_id", tags: ["sources"] }, (sources) => {
  sources
    .list({
      auth: true,
      summary: "List sources",
      description:
        "Personal sources, or a project's when project_id is set. scope=context lists the project's context collection; scope=conversation lists the available context sources in full, as conversations read them.",
      querySchema: sourceListQuerySchema,
      responses: { 200: { description: "Sources", schema: scopedSourceListResponseSchema } },
      handler: ({ query, serviceContext, user }) => {
        if (query.scope === "context" && query.project_id) {
          return listProjectContextSources(serviceContext, user.id, query.project_id);
        }

        if (query.scope === "conversation" && query.project_id) {
          return listProjectConversationSources(serviceContext, user.id, query.project_id);
        }

        return listSources(serviceContext, user.id, {
          projectId: query.project_id,
          kind: query.kind,
          generation: query.generation,
        });
      },
    })
    .create({
      auth: true,
      summary: "Create a source",
      bodySchema: createSourceRequestSchema,
      responses: { 200: { description: "The source", schema: sourceSchema } },
      handler: ({ body, serviceContext }) =>
        fileKnowledgeSource(serviceContext, {
          origin: body.kind === "text" ? "note" : body.kind === "url" ? "page" : "manual",
          projectId: body.projectId ?? null,
          conversationId: body.conversationId,
          connectionId: body.connectionId,
          kind: body.kind,
          title: body.title,
          status: body.status,
          provider: body.provider ?? null,
          externalUri: body.externalUri,
          vectorId: body.vectorId,
          content: body.content ?? undefined,
          metadata: body.metadata,
        }),
    })
    .view("search", {
      auth: true,
      summary: "Search project knowledge",
      querySchema: knowledgeSearchQuerySchema,
      responses: {
        200: { description: "Passages", schema: projectKnowledgeSearchResponseSchema },
      },
      handler: ({ query, serviceContext }) =>
        searchProjectKnowledge(serviceContext, {
          query: query.query,
          projectId: query.project_id,
          top_k: query.top_k,
          kinds: query.kinds,
          resourceTypes: query.resource_types,
          origins: query.origins,
          providers: query.providers,
          collectionIds: query.collection_ids,
          syncIds: query.sync_ids,
          since: query.since,
          until: query.until,
          includeExternal: query.include_external,
        }),
    })
    .read({
      auth: true,
      summary: "Read a source",
      paramSchema: sourceParamsSchema,
      responses: { 200: { description: "The source", schema: sourceSchema } },
      handler: ({ params, serviceContext, user }) =>
        getSource(serviceContext, user.id, params.source_id),
    })
    .update({
      auth: true,
      summary: "Update a source",
      paramSchema: sourceParamsSchema,
      bodySchema: updateSourceSchema,
      responses: { 200: { description: "The source", schema: sourceSchema } },
      handler: ({ body, params, serviceContext, user }) =>
        updateSource(serviceContext, user.id, params.source_id, body),
    })
    .delete({
      auth: true,
      summary: "Delete a source",
      paramSchema: sourceParamsSchema,
      responses: { 200: { description: "Deleted", schema: deletedResponseSchema } },
      handler: async ({ params, serviceContext, user }) => {
        await deleteSource(serviceContext, user.id, params.source_id);

        return { deleted: true };
      },
    });

  sources
    .singleton("knowledge")
    .read({
      auth: true,
      summary: "Read a document's knowledge state",
      description:
        "Where the document came from, how it is stored and indexed, each enrichment's status, its topics and entities, related documents and its controls.",
      paramSchema: sourceParamsSchema,
      responses: { 200: { description: "Knowledge state", schema: knowledgeDocumentStateSchema } },
      handler: ({ params, serviceContext }) =>
        getKnowledgeDocumentState(serviceContext, params.source_id),
    })
    .update({
      auth: true,
      summary: "Change a document's knowledge controls",
      description:
        "Keep a document out of answers, set when it expires or mark how sensitive it is. Confidential documents are never given to teammates.",
      paramSchema: sourceParamsSchema,
      bodySchema: knowledgeDocumentControlsSchema,
      responses: { 200: { description: "Knowledge state", schema: knowledgeDocumentStateSchema } },
      handler: ({ body, params, serviceContext }) =>
        setKnowledgeDocumentControls(serviceContext, params.source_id, body),
    })
    .action("enrich", {
      auth: true,
      summary: "Read a document a particular way",
      description:
        "Runs one on-request enricher, such as framing for an article or reading for a receipt, invoice or claim. readAs picks the form a reading fills in.",
      paramSchema: sourceParamsSchema,
      bodySchema: enrichSourceSchema,
      responses: { 200: { description: "The source", schema: sourceSchema } },
      handler: ({ body, params, serviceContext }) =>
        enrichKnowledgeDocument(serviceContext, params.source_id, body),
    })
    .action("reprocess", {
      auth: true,
      summary: "Process a document again",
      description: "Runs its enrichers and indexing again where anything is out of date or failed.",
      paramSchema: sourceParamsSchema,
      responses: { 200: { description: "Knowledge state", schema: knowledgeDocumentStateSchema } },
      handler: ({ params, serviceContext }) =>
        reprocessKnowledgeDocument(serviceContext, params.source_id),
    });

  sources.collection("knowledge_descriptors", "descriptor_id").list({
    auth: true,
    summary: "List document types connector syncs can follow",
    querySchema: knowledgeDescriptorListQuerySchema,
    responses: { 200: { description: "Document types", schema: knowledgeDescriptorListSchema } },
    handler: async ({ query }) => listKnowledgeDescriptors(query.provider),
  });

  sources.sub("revisions", "revision_id").list({
    auth: true,
    summary: "List a note's earlier versions",
    description:
      "One entry per editing session, newest first. Only notes and other text keep versions.",
    paramSchema: sourceParamsSchema,
    responses: { 200: { description: "Versions", schema: sourceRevisionListSchema } },
    handler: ({ params, serviceContext, user }) =>
      listSourceRevisions(serviceContext, user.id, params.source_id),
  });

  sources
    .sub("comments", "comment_id")
    .list({
      auth: true,
      summary: "List a note's discussion",
      paramSchema: sourceParamsSchema,
      querySchema: documentCommentListQuerySchema,
      responses: { 200: { description: "Discussion", schema: documentCommentListSchema } },
      handler: ({ serviceContext, user, params, query }) =>
        listDocumentComments(
          serviceContext,
          user.id,
          { type: "source", id: params.source_id },
          query.after,
        ),
    })
    .create({
      auth: true,
      summary: "Comment on a note",
      paramSchema: sourceParamsSchema,
      bodySchema: createDocumentCommentSchema,
      responses: { 200: { description: "The comment", schema: documentCommentSchema } },
      handler: ({ serviceContext, user, params, body }) =>
        createDocumentComment(
          serviceContext,
          user.id,
          { type: "source", id: params.source_id },
          body,
        ),
    })
    .update({
      auth: true,
      summary: "Resolve or reopen a thread on a note",
      paramSchema: sourceParamsSchema.extend({ comment_id: z.string().min(1) }),
      bodySchema: resolveDocumentThreadSchema,
      responses: { 200: { description: "The thread", schema: documentCommentSchema } },
      handler: ({ serviceContext, user, params, body }) =>
        resolveDocumentThread(
          serviceContext,
          user.id,
          { type: "source", id: params.source_id },
          params.comment_id,
          body,
        ),
    });

  sources
    .action("restore", {
      auth: true,
      summary: "Bring back an earlier version of a note",
      description: "Saves the earlier version as the newest one, so nothing in between is lost.",
      paramSchema: sourceParamsSchema,
      bodySchema: restoreSourceRevisionSchema,
      responses: { 200: { description: "The source", schema: sourceSchema } },
      handler: ({ body, params, serviceContext, user }) =>
        restoreSourceRevision(serviceContext, user.id, params.source_id, body),
    })
    .action("format", {
      auth: true,
      summary: "Rework a document's text",
      description:
        "Tidies the text, or reworks it to the prompt. Returns the new text without saving it.",
      paramSchema: sourceParamsSchema,
      bodySchema: formatSourceSchema,
      responses: { 200: { description: "Reworked text", schema: formatSourceResponseSchema } },
      handler: ({ body, params, serviceContext }) =>
        formatSourceText(serviceContext, params.source_id, body.prompt),
    })
    .collectionAction("media_notes", {
      auth: true,
      summary: "Draft notes from a recording link",
      description:
        "Transcribes an audio or video URL and writes the chosen notes as Markdown, ready to drop into a note.",
      bodySchema: generateNotesFromMediaSchema,
      responses: {
        200: { description: "Drafted notes", schema: generateNotesFromMediaResponseSchema },
      },
      handler: ({ body, serviceContext }) => draftNotesFromMedia(serviceContext, body),
    });

  sources
    .action("transcribe", {
      auth: true,
      summary: "Transcribe an audio or video source",
      description:
        "Queues a transcript. The source's media metadata reports progress, and the transcript becomes its searchable content.",
      paramSchema: sourceParamsSchema,
      responses: { 200: { description: "The source", schema: sourceSchema } },
      handler: ({ params, serviceContext, user }) =>
        startSourceTranscription(serviceContext, user.id, params.source_id),
    })
    .action("notes", {
      auth: true,
      summary: "Write notes for a transcribed source",
      description: "Summarises the transcript into a summary, decisions and action items.",
      paramSchema: sourceParamsSchema,
      bodySchema: summariseSourceSchema,
      responses: { 200: { description: "The source", schema: sourceSchema } },
      handler: ({ body, params, serviceContext }) =>
        summariseSource(serviceContext, params.source_id, body),
    })
    .action("listen", {
      auth: true,
      summary: "Read a source aloud",
      description:
        "Narrates the source's text passage by passage. Its listen metadata reports which passages are ready, so playback can start with the first.",
      paramSchema: sourceParamsSchema,
      responses: { 200: { description: "The source", schema: sourceSchema } },
      handler: ({ params, serviceContext, user }) =>
        startSourceListen(serviceContext, user.id, params.source_id),
    })
    .action("cover", {
      auth: true,
      summary: "Generate cover art for a source",
      paramSchema: sourceParamsSchema,
      bodySchema: createSourceCoverSchema,
      responses: { 200: { description: "The source", schema: sourceSchema } },
      handler: ({ body, params, serviceContext }) =>
        createSourceCover(serviceContext, params.source_id, body),
    })
    .collectionAction("podcasts", {
      auth: true,
      summary: "Generate a podcast episode from sources",
      description:
        "Creates a podcast source that stays processing while two hosts' conversation is written and voiced.",
      bodySchema: generatePodcastSchema,
      responses: { 200: { description: "The episode", schema: sourceSchema } },
      handler: ({ body, serviceContext }) => startPodcastGeneration(serviceContext, body),
    });

  sources.sub("listen", "passage").read({
    auth: true,
    summary: "Stream one read-aloud passage of a source",
    paramSchema: sourceListenPassageParamsSchema,
    responses: { 200: { description: "Passage audio", mediaTypes: ["audio/*"] } },
    handler: ({ params, raw, serviceContext, user }) =>
      readSourceListenAudio(
        serviceContext,
        user.id,
        params.source_id,
        params.passage,
        raw.req.header("range"),
      ),
  });

  sources.singleton("cover").read({
    auth: true,
    summary: "Download a source's cover art",
    paramSchema: sourceParamsSchema,
    responses: { 200: { description: "Cover image", mediaTypes: ["image/*"] } },
    handler: async ({ params, serviceContext, user }) =>
      readSourceCoverObject(
        serviceContext,
        await requireSourceAccess(serviceContext, user.id, params.source_id),
      ),
  });

  const generations = sources.collection("generations", "generation_id");

  generations.create({
    auth: true,
    summary: "Generate images, video or model output into Sources",
    description:
      "type=studio runs one prompt across several image or video models; type=model runs one model with its own inputs. Each run is a source that stays processing until its media arrives.",
    bodySchema: generateSourceMediaSchema,
    responses: { 200: { description: "Started generations", schema: startedGenerationsSchema } },
    handler: ({ body, serviceContext }) => startSourceGeneration(serviceContext, body),
  });

  generations.collection("models", "model_id").list({
    auth: "user-or-anonymous",
    summary: "List image and video generation models",
    querySchema: studioModelsQuerySchema,
    responses: { 200: { description: "Generation models", schema: studioModelListSchema } },
    handler: async ({ query, serviceContext, user }) =>
      listPageOf(
        await listCanvasModels({ env: serviceContext.env, mode: query.mode, userId: user?.id }),
        (model) => model.id,
      ),
  });

  generations.collection("replicate_models", "model_id").list({
    auth: "user-or-anonymous",
    summary: "List Replicate models",
    responses: {
      200: { description: "Replicate models", schema: listSchema(replicateModelSchema) },
    },
    handler: async () => listPageOf(listReplicateModels(), (model) => model.id),
  });

  sources
    .collection("drawings", "drawing_id")
    .create({
      auth: true,
      summary: "Paint a sketch into an image source",
      description: "Keeps the sketch and the painting as image sources.",
      querySchema: projectQuerySchema,
      formSchema: drawingSchema,
      responses: { 200: { description: "The painting", schema: sourceSchema } },
      handler: async ({ query, raw, serviceContext }) =>
        paintDrawing(
          serviceContext,
          drawingSchema.parse(await raw.req.parseBody()).drawing,
          query.project_id,
        ),
    })
    .collectionAction("guess", {
      auth: true,
      summary: "Guess what a sketch shows",
      querySchema: projectQuerySchema,
      formSchema: guessDrawingSchema,
      responses: {
        200: { description: "The guess", schema: z.object({ guess: z.string() }) },
      },
      handler: async ({ query, raw, serviceContext }) =>
        guessDrawingFromImage(
          serviceContext,
          guessDrawingSchema.parse(await raw.req.parseBody()).drawing,
          query.project_id,
        ),
    });

  sources.singleton("content").read({
    auth: "user-or-anonymous",
    summary: "Download a source's file",
    paramSchema: sourceParamsSchema,
    responses: { 200: { description: "Source file", mediaTypes: ["*/*"] } },
    handler: async ({ params, raw, serviceContext, user }) => {
      const file = await readPrivateFile({
        context: serviceContext,
        kind: "source",
        resourceId: params.source_id,
        userId: user?.id,
      });

      return getPrivateFileResponse(file.record, file.object, raw.req.header("range"));
    },
  });

  const collections = sources.collection("collections", "collection_id");

  collections
    .list({
      auth: true,
      summary: "List source collections",
      querySchema: sourceCollectionListQuerySchema,
      responses: {
        200: { description: "Collections", schema: sourceCollectionListResponseSchema },
      },
      handler: ({ query, serviceContext, user }) =>
        listSourceCollections(serviceContext, user.id, {
          projectId: query.project_id,
          kinds: query.kinds,
        }),
    })
    .create({
      auth: true,
      summary: "Create a source collection",
      bodySchema: createSourceCollectionSchema,
      responses: { 200: { description: "The collection", schema: sourceCollectionSchema } },
      handler: ({ body, serviceContext, user }) =>
        createSourceCollection(serviceContext, user.id, body),
    })
    .update({
      auth: true,
      summary: "Change a source collection",
      description:
        "Rename a folder, or set readAs so every file added to it is read as a receipt, invoice or damage claim.",
      paramSchema: collectionParamsSchema,
      bodySchema: updateSourceCollectionSchema,
      responses: { 200: { description: "The collection", schema: sourceCollectionSchema } },
      handler: ({ body, params, serviceContext, user }) =>
        updateSourceCollection(serviceContext, user.id, params.collection_id, body),
    })
    .delete({
      auth: true,
      summary: "Delete a source collection",
      paramSchema: collectionParamsSchema,
      responses: { 200: { description: "Deleted", schema: deletedResponseSchema } },
      handler: async ({ params, serviceContext, user }) => {
        await deleteSourceCollection(serviceContext, user.id, params.collection_id);

        return { deleted: true };
      },
    });

  collections
    .action("studio", {
      auth: true,
      summary: "Make a report from a folder",
      description: "Writes a report from the folder's files. It lands in Made and in the folder.",
      paramSchema: collectionParamsSchema,
      bodySchema: folderStudioRequestSchema,
      responses: {
        200: { description: "The pending report", schema: notebookStudioResponseSchema },
      },
      handler: ({ body, params, serviceContext }) =>
        startFolderStudio(serviceContext, params.collection_id, body),
    })
    .action("feed", {
      auth: true,
      summary: "Create a private RSS feed link for a podcast show",
      description:
        "Returns a new feed URL for podcast apps. Any earlier link for the show stops working.",
      paramSchema: collectionParamsSchema,
      responses: {
        200: { description: "The feed link", schema: enablePodcastFeedResponseSchema },
      },
      handler: ({ params, raw, serviceContext, user }) =>
        enablePodcastFeed(
          serviceContext,
          user.id,
          params.collection_id,
          publicBaseUrl(serviceContext.env, raw.req.url),
        ),
    })
    .shared({
      auth: false,
      summary: "Read a podcast show's RSS feed",
      paramSchema: feedParamsSchema,
      responses: { 200: { description: "RSS feed", mediaTypes: ["application/rss+xml"] } },
      handler: ({ params, raw, serviceContext }) =>
        readPodcastFeed(
          serviceContext,
          params.token,
          publicBaseUrl(serviceContext.env, raw.req.url),
        ),
    })
    .shared(
      {
        auth: false,
        summary: "Download a podcast episode from its feed",
        paramSchema: feedFileParamsSchema,
        responses: { 200: { description: "Episode audio", mediaTypes: ["audio/*"] } },
        handler: ({ params, serviceContext }) =>
          readPodcastFeedFile(serviceContext, params.token, params.source_id, "audio"),
      },
      ":source_id",
    )
    .shared(
      {
        auth: false,
        summary: "Download a podcast episode's cover art from its feed",
        paramSchema: feedFileParamsSchema,
        responses: { 200: { description: "Cover image", mediaTypes: ["image/*"] } },
        handler: ({ params, serviceContext }) =>
          readPodcastFeedFile(serviceContext, params.token, params.source_id, "cover"),
      },
      ":source_id/cover",
    );

  collections.singleton("feed").delete({
    auth: true,
    summary: "Turn off a podcast show's RSS feed",
    paramSchema: collectionParamsSchema,
    responses: { 200: { description: "Deleted", schema: deletedResponseSchema } },
    handler: async ({ params, serviceContext, user }) => {
      await disablePodcastFeed(serviceContext, user.id, params.collection_id);

      return { deleted: true };
    },
  });

  collections
    .sub("sources", "source_id")
    .list({
      auth: true,
      summary: "List a collection's sources",
      paramSchema: collectionParamsSchema,
      responses: { 200: { description: "Sources", schema: sourceListResponseSchema } },
      handler: ({ params, serviceContext, user }) =>
        listCollectionSources(serviceContext, user.id, params.collection_id),
    })
    .create({
      auth: true,
      summary: "Add sources to a collection",
      paramSchema: collectionParamsSchema,
      bodySchema: addCollectionSourcesSchema,
      responses: {
        200: {
          description: "Sources added",
          schema: z.object({ added: z.number().int().nonnegative() }),
        },
      },
      handler: ({ body, params, serviceContext, user }) =>
        addCollectionSources(serviceContext, user.id, params.collection_id, body.sourceIds),
    });

  collections
    .sub("outputs", "output_id")
    .list({
      auth: true,
      summary: "List a folder's made items",
      paramSchema: collectionParamsSchema,
      responses: { 200: { description: "Made items", schema: outputListResponseSchema } },
      handler: ({ params, serviceContext, user }) =>
        listCollectionOutputs(serviceContext, user.id, params.collection_id),
    })
    .create({
      auth: true,
      summary: "Add made items to a folder",
      paramSchema: collectionParamsSchema,
      bodySchema: addCollectionOutputsSchema,
      responses: {
        200: {
          description: "Made items added",
          schema: z.object({ added: z.number().int().nonnegative() }),
        },
      },
      handler: ({ body, params, serviceContext, user }) =>
        addCollectionOutputs(serviceContext, user.id, params.collection_id, body.outputIds),
    });

  sources
    .collection("knowledge_syncs", "sync_id")
    .list({
      auth: true,
      summary: "List a project's or a notebook's knowledge syncs",
      querySchema: knowledgeSyncListQuerySchema,
      responses: { 200: { description: "Knowledge syncs", schema: knowledgeSyncListSchema } },
      handler: ({ query, serviceContext }) =>
        listKnowledgeSyncs(serviceContext, {
          projectId: query.project_id,
          notebookId: query.notebook_id,
        }),
    })
    .create({
      auth: true,
      summary: "Start a knowledge sync",
      bodySchema: createKnowledgeSyncSchema,
      responses: { 200: { description: "The sync", schema: knowledgeSyncSchema } },
      handler: ({ body, serviceContext }) => createKnowledgeSync(serviceContext, body),
    })
    .update({
      auth: true,
      summary: "Pause, resume or refresh a knowledge sync",
      paramSchema: syncParamsSchema,
      bodySchema: updateKnowledgeSyncSchema,
      responses: { 200: { description: "The sync", schema: knowledgeSyncSchema } },
      handler: ({ params, body, serviceContext }) =>
        controlKnowledgeSync(serviceContext, params.sync_id, body),
    })
    .delete({
      auth: true,
      summary: "Remove a knowledge sync",
      paramSchema: syncParamsSchema,
      responses: { 200: { description: "Deleted", schema: deletedResponseSchema } },
      handler: async ({ params, serviceContext }) => {
        await deleteKnowledgeSync(serviceContext, params.sync_id);

        return { deleted: true };
      },
    });
});

export default app;

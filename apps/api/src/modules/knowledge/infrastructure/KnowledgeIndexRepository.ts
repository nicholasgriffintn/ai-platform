import { paginate } from "@ngriffin_uk/polychat-utility-server/arrays";
import {
  type SQL,
  and,
  desc,
  eq,
  getTableColumns,
  inArray,
  isNull,
  lt,
  or,
  sql,
  exists,
  gte,
  ne,
  notExists,
} from "drizzle-orm";
import { unionAll } from "drizzle-orm/sqlite-core";

import { WORKERS_EMBEDDING_PROVIDER } from "~/config/storage";
import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import type { DatabaseClient } from "~/infrastructure/database/client";
import {
  searchChunk,
  searchDocument,
  resource,
  resourceLink,
} from "~/infrastructure/database/schema";
import {
  currentTimestamp,
  keepValue,
  requiredColumn,
  isInList,
  typedColumn,
} from "~/infrastructure/database/sql";
import type { PendingEmbeddingDocument } from "~/modules/knowledge/application/index/chunks";
import { sourceIsVisible } from "~/modules/sources/infrastructure/source-visibility";
import type { EmbeddingRuntimeTarget, IEnv } from "~/types";

const knowledgeIndexDocumentColumns = {
  ...getTableColumns(searchDocument),
  user_id: requiredColumn(searchDocument.user_id),
  source_id: requiredColumn(searchDocument.source_id),
  source_revision: requiredColumn(searchDocument.source_revision),
  status: requiredColumn(searchDocument.status),
  target: requiredColumn(searchDocument.target),
};

export type IndexedResourceType = "source" | "output" | "memory";

export interface KnowledgeFilters {
  kinds?: readonly string[];
  resourceTypes?: readonly IndexedResourceType[];
  origins?: readonly string[];
  providers?: readonly string[];
  collectionIds?: readonly string[];
  syncIds?: readonly string[];
  since?: string;
  until?: string;
  excludeConfidential?: boolean;
}

export interface KnowledgeScope {
  userId: number;
  projectId?: string;
  sourceIds?: readonly string[];
  filters?: KnowledgeFilters;
}

export interface IndexableResource {
  resource_type: IndexedResourceType;
  id: string;
  created_by_user_id: number;
  project_id: string | null;
  connection_id: string | null;
  kind: string;
  title: string;
  status: string;
  content: string | null;
  provider: string | null;
  external_uri: string | null;
  metadata: string;
  updated_at: string | null;
  search_revision: number;
  sensitivity: string | null;
  mime_type: string | null;
}

export interface KnowledgeIndexDocument {
  id: string;
  resource_type: IndexedResourceType;
  source_id: string;
  source_revision: number;
  user_id: number;
  project_id: string | null;
  status: "lexical" | "active" | "stale";
  target: string;
  lease_token: string | null;
  lease_expires_at: string | null;
}

export interface KnowledgePassage {
  id: string;
  resourceType: IndexedResourceType;
  sourceId: string;
  sourceRevision: number;
  chunkIndex: number;
  title: string;
  content: string;
  type: string;
  origin: string | null;
  provider: string | null;
  externalUri: string | null;
  updatedAt: string | null;
  upstreamRevision: string | number | null;
  lastSyncedAt: string | null;
  target: string;
  userId: number;
  retrieval: "included" | "excluded";
  sensitivity: string;
}

export interface KnowledgeIndexCandidate {
  id: string;
  resource_type: IndexedResourceType;
  user_id: number | null;
  project_id: string | null;
  search_revision: number | null;
}

export const INDEXED_OUTPUT_KINDS = ["document", "deck", "sheet"] as const;
export const INDEXED_MEMORY_KINDS = ["memory", "teammate_context"] as const;

const CHUNKS_PER_STATEMENT = 50;

function indexedResources(database: DatabaseClient) {
  const sources = database
    .select({
      resource_type: resource.resource_type,
      id: resource.id,
      created_by_user_id: resource.created_by_user_id,
      project_id: resource.project_id,
      connection_id: resource.connection_id,
      kind: resource.kind,
      title: resource.title,
      status: resource.status,
      content: resource.content,
      provider: resource.provider,
      external_uri: resource.external_uri,
      metadata: resource.metadata,
      updated_at: resource.updated_at,
      search_revision: resource.search_revision,
      sensitivity: resource.sensitivity,
      mime_type: resource.mime_type,
    })
    .from(resource)
    .where(sql`${resource.resource_type} = 'source'`);
  const outputs = database
    .select({
      resource_type: resource.resource_type,
      id: resource.id,
      created_by_user_id: resource.created_by_user_id,
      project_id: resource.project_id,
      connection_id: sql<string | null>`NULL`.as("connection_id"),
      kind: resource.kind,
      title: resource.title,
      status: sql<
        string | null
      >`CASE WHEN ${resource.status} = 'ready' AND ${resource.deleted_at} IS NULL THEN 'available'
        ELSE 'archived' END`.as("status"),
      content: resource.content,
      provider: sql<string | null>`NULL`.as("provider"),
      external_uri: sql<string | null>`NULL`.as("external_uri"),
      metadata: sql<Record<string, unknown> | null>`'{}'`.as("metadata"),
      updated_at: resource.updated_at,
      search_revision: resource.search_revision,
      sensitivity: resource.sensitivity,
      mime_type: resource.mime_type,
    })
    .from(resource)
    .where(sql`${resource.resource_type} = 'output'`);
  const memories = database
    .select({
      resource_type: resource.resource_type,
      id: resource.id,
      created_by_user_id: sql<number>`CASE WHEN ${resource.scope_type} = 'personal'
          THEN CAST(${resource.scope_id} AS INTEGER) ELSE ${resource.created_by_user_id} END`.as(
        "created_by_user_id",
      ),
      project_id: resource.project_id,
      connection_id: sql<string | null>`NULL`.as("connection_id"),
      kind: resource.kind,
      title: resource.title,
      status: sql<
        string | null
      >`CASE WHEN ${resource.deleted_at} IS NULL THEN 'available' ELSE 'archived' END`.as("status"),
      content: resource.content,
      provider: sql<string | null>`NULL`.as("provider"),
      external_uri: sql<string | null>`NULL`.as("external_uri"),
      metadata: sql<Record<string, unknown> | null>`COALESCE(${resource.metadata}, '{}')`.as(
        "metadata",
      ),
      updated_at: resource.updated_at,
      search_revision: resource.search_revision,
      sensitivity: resource.sensitivity,
      mime_type: resource.mime_type,
    })
    .from(resource)
    .where(sql`${resource.resource_type} = 'memory'`);

  return unionAll(sources, outputs, memories).as("s");
}

type IndexedResources = ReturnType<typeof indexedResources>;

function passageColumns(indexed: IndexedResources) {
  const metadataText = (path: string) =>
    sql`CASE WHEN json_type(${indexed.metadata}, ${path}) = 'text' THEN json_extract(${indexed.metadata}, ${path}) END`;

  return {
    id: searchChunk.id,
    resourceType: typedColumn<IndexedResourceType>(indexed.resource_type),
    sourceId: indexed.id,
    sourceRevision: requiredColumn(searchDocument.source_revision),
    chunkIndex: searchChunk.chunk_index,
    title: requiredColumn(indexed.title),
    content: searchChunk.content,
    type: requiredColumn(indexed.kind),
    provider: indexed.provider,
    externalUri: indexed.external_uri,
    updatedAt: indexed.updated_at,
    target: requiredColumn(searchDocument.target),
    userId: requiredColumn(searchDocument.user_id),
    retrieval: sql<
      KnowledgePassage["retrieval"]
    >`CASE WHEN json_extract(${indexed.metadata}, '$.retrieval') = 'excluded' THEN 'excluded' ELSE 'included' END`,
    sensitivity: sql<KnowledgePassage["sensitivity"]>`COALESCE(${indexed.sensitivity}, '')`,
    origin: sql<KnowledgePassage["origin"]>`${metadataText("$.origin")}`,
    upstreamRevision: sql<
      KnowledgePassage["upstreamRevision"]
    >`CASE WHEN json_type(${indexed.metadata}, '$.upstream.revision') IN ('integer', 'real', 'text')
      THEN json_extract(${indexed.metadata}, '$.upstream.revision') ELSE NULL END`,
    lastSyncedAt: sql<KnowledgePassage["lastSyncedAt"]>`${metadataText("$.upstream.syncedAt")}`,
  };
}

function isCurrent(indexed: IndexedResources): SQL | undefined {
  return and(
    eq(searchDocument.document_type, "source"),
    eq(indexed.resource_type, searchDocument.resource_type),
    eq(indexed.id, searchDocument.source_id),
    eq(indexed.search_revision, searchDocument.source_revision),
    eq(indexed.status, "available"),
    or(ne(indexed.resource_type, "source"), ne(indexed.kind, "memory")),
    sourceIsVisible(indexed),
  );
}

function isRetrievable(indexed: IndexedResources): SQL {
  return sql`json_extract(${indexed.metadata}, '$.retrieval') IS NOT 'excluded'`;
}

const chunkDocument = and(
  eq(searchDocument.document_type, searchChunk.document_type),
  eq(searchDocument.id, searchChunk.document_id),
);

function matchesScope(
  database: DatabaseClient,
  indexed: IndexedResources,
  scope: KnowledgeScope,
): SQL | undefined {
  const filters = scope.filters ?? {};

  return and(
    scope.projectId
      ? eq(indexed.project_id, scope.projectId)
      : and(isNull(indexed.project_id), eq(indexed.created_by_user_id, scope.userId)),
    scope.sourceIds ? isInList(indexed.id, scope.sourceIds) : undefined,
    filters.kinds?.length ? isInList(indexed.kind, filters.kinds) : undefined,
    filters.resourceTypes?.length
      ? isInList(indexed.resource_type, filters.resourceTypes)
      : ne(indexed.resource_type, "memory"),
    filters.origins?.length
      ? isInList(sql`json_extract(${indexed.metadata}, '$.origin')`, filters.origins)
      : undefined,
    filters.providers?.length ? isInList(indexed.provider, filters.providers) : undefined,
    filters.collectionIds?.length
      ? exists(
          database
            .select({ found: sql`1` })
            .from(resourceLink)
            .where(
              and(
                isInList(resourceLink.collection_id, filters.collectionIds),
                or(
                  and(
                    eq(indexed.resource_type, "source"),
                    eq(resourceLink.kind, "source_collection"),
                    eq(resourceLink.source_id, indexed.id),
                  ),
                  and(
                    eq(indexed.resource_type, "output"),
                    eq(resourceLink.kind, "output_collection"),
                    eq(resourceLink.output_id, indexed.id),
                  ),
                ),
              ),
            ),
        )
      : undefined,
    filters.syncIds?.length
      ? or(
          isInList(sql`json_extract(${indexed.metadata}, '$.syncId')`, filters.syncIds),
          isInList(
            sql`json_extract(${indexed.metadata}, '$.knowledgeFeed.syncId')`,
            filters.syncIds,
          ),
        )
      : undefined,
    filters.since ? sql`${indexed.updated_at} >= datetime(${filters.since})` : undefined,
    filters.until ? sql`${indexed.updated_at} <= datetime(${filters.until})` : undefined,
    filters.excludeConfidential ? sql`${indexed.sensitivity} IS NOT 'confidential'` : undefined,
  );
}

export class KnowledgeIndexRepository extends BaseRepository<Pick<IEnv, "DB">> {
  async getResource(
    resourceType: IndexedResourceType,
    id: string,
  ): Promise<IndexableResource | null> {
    const indexed = indexedResources(this.database);
    const row = await this.database
      .select({
        resource_type: typedColumn<IndexedResourceType>(indexed.resource_type),
        id: indexed.id,
        created_by_user_id: indexed.created_by_user_id,
        project_id: indexed.project_id,
        connection_id: indexed.connection_id,
        kind: requiredColumn(indexed.kind),
        title: requiredColumn(indexed.title),
        status: requiredColumn(indexed.status),
        content: indexed.content,
        provider: indexed.provider,
        external_uri: indexed.external_uri,
        metadata: typedColumn<string>(indexed.metadata),
        updated_at: indexed.updated_at,
        search_revision: requiredColumn(indexed.search_revision),
        sensitivity: indexed.sensitivity,
        mime_type: indexed.mime_type,
      })
      .from(indexed)
      .where(and(eq(indexed.resource_type, resourceType), eq(indexed.id, id)))
      .get();

    return row ?? null;
  }

  async getDocument(
    resourceType: IndexedResourceType,
    sourceId: string,
    revision: number,
  ): Promise<KnowledgeIndexDocument | null> {
    return (
      (await this.database
        .select(knowledgeIndexDocumentColumns)
        .from(searchDocument)
        .where(
          and(
            eq(searchDocument.document_type, "source"),
            eq(searchDocument.resource_type, resourceType),
            eq(searchDocument.source_id, sourceId),
            eq(searchDocument.source_revision, revision),
          ),
        )
        .get()) ?? null
    );
  }

  async latestDocument(
    resourceType: IndexedResourceType,
    sourceId: string,
  ): Promise<KnowledgeIndexDocument | null> {
    return (
      (await this.database
        .select(knowledgeIndexDocumentColumns)
        .from(searchDocument)
        .where(
          and(
            eq(searchDocument.document_type, "source"),
            eq(searchDocument.resource_type, resourceType),
            eq(searchDocument.source_id, sourceId),
          ),
        )
        .orderBy(desc(searchDocument.source_revision))
        .limit(1)
        .get()) ?? null
    );
  }

  async prepare(
    indexable: IndexableResource,
    document: PendingEmbeddingDocument,
    target: EmbeddingRuntimeTarget,
    userId: number,
  ): Promise<void> {
    const indexed = indexedResources(this.database);
    const isStillCurrent = exists(
      this.database
        .select({ found: sql`1` })
        .from(indexed)
        .where(
          and(
            eq(indexed.resource_type, indexable.resource_type),
            eq(indexed.id, indexable.id),
            eq(indexed.search_revision, indexable.search_revision),
            eq(indexed.status, "available"),
            sourceIsVisible(indexed),
          ),
        ),
    );

    await this.database.run(sql`INSERT INTO search_document
         (document_type, resource_type, id, source_id, source_revision, user_id, project_id, target)
       SELECT 'source', ${indexable.resource_type}, ${document.documentId}, ${indexable.id}, ${indexable.search_revision},
         ${userId}, ${indexable.project_id}, ${JSON.stringify(target)}
       WHERE ${isStillCurrent}
       ON CONFLICT(resource_type, source_id, source_revision) WHERE document_type = 'source' DO NOTHING`);

    const isNotStale = exists(
      this.database
        .select({ found: sql`1` })
        .from(searchDocument)
        .where(
          and(
            eq(searchDocument.document_type, "source"),
            eq(searchDocument.id, document.documentId),
            ne(searchDocument.status, "stale"),
          ),
        ),
    );

    for (const chunks of paginate(document.chunks, CHUNKS_PER_STATEMENT)) {
      const rows = JSON.stringify(
        chunks.map((chunk) => ({
          ...chunk,
          metadata: chunk.metadata ? JSON.stringify(chunk.metadata) : null,
        })),
      );

      await this.database
        .run(sql`INSERT INTO search_chunk (document_type, id, document_id, chunk_index, title, content, metadata)
         SELECT 'source', json_extract(value, '$.vectorId'), ${document.documentId}, json_extract(value, '$.index'),
                ${indexable.title}, json_extract(value, '$.content'), json_extract(value, '$.metadata')
         FROM json_each(${rows})
         WHERE ${isStillCurrent} AND ${isNotStale}
         ON CONFLICT(document_type, id) DO NOTHING`);
    }
  }

  async claim(documentId: string, token: string, status: "lexical" | "stale"): Promise<boolean> {
    const result = await this.database
      .update(searchDocument)
      .set({
        lease_token: token,
        lease_expires_at: sql`datetime('now', '+10 minutes')`,
        updated_at: keepValue(searchDocument.updated_at),
      })
      .where(
        and(
          eq(searchDocument.document_type, "source"),
          eq(searchDocument.id, documentId),
          eq(searchDocument.status, status),
          or(
            isNull(searchDocument.lease_token),
            lt(searchDocument.lease_expires_at, currentTimestamp),
          ),
        ),
      );

    return result.meta.changes === 1;
  }

  async release(documentId: string, token: string): Promise<void> {
    await this.database
      .update(searchDocument)
      .set({
        lease_token: null,
        lease_expires_at: null,
        updated_at: keepValue(searchDocument.updated_at),
      })
      .where(
        and(
          eq(searchDocument.document_type, "source"),
          eq(searchDocument.id, documentId),
          eq(searchDocument.lease_token, token),
        ),
      );
  }

  private isLeased(documentId: string, token: string): SQL | undefined {
    const indexed = indexedResources(this.database);

    return and(
      eq(searchDocument.document_type, "source"),
      eq(searchDocument.id, documentId),
      eq(searchDocument.status, "lexical"),
      eq(searchDocument.lease_token, token),
      gte(searchDocument.lease_expires_at, currentTimestamp),
      exists(
        this.database
          .select({ found: sql`1` })
          .from(indexed)
          .where(isCurrent(indexed)),
      ),
    );
  }

  async renew(documentId: string, token: string): Promise<boolean> {
    const result = await this.database
      .update(searchDocument)
      .set({
        lease_expires_at: sql`datetime('now', '+10 minutes')`,
        updated_at: keepValue(searchDocument.updated_at),
      })
      .where(this.isLeased(documentId, token));

    return result.meta.changes === 1;
  }

  async activate(documentId: string, token: string): Promise<boolean> {
    const result = await this.database
      .update(searchDocument)
      .set({ status: "active", updated_at: keepValue(searchDocument.updated_at) })
      .where(
        and(
          this.isLeased(documentId, token),
          notExists(
            this.database
              .select({ found: sql`1` })
              .from(searchChunk)
              .where(
                and(
                  eq(searchChunk.document_type, "source"),
                  eq(searchChunk.document_id, searchDocument.id),
                  sql`${searchChunk.lifecycle_status} IS NOT 'active'`,
                ),
              ),
          ),
        ),
      );

    return result.meta.changes === 1;
  }

  pendingChunks(
    documentId: string,
  ): Promise<{ id: string; content: string; chunk_index: number }[]> {
    return this.database
      .select({
        id: searchChunk.id,
        content: searchChunk.content,
        chunk_index: searchChunk.chunk_index,
      })
      .from(searchChunk)
      .where(
        and(
          eq(searchChunk.document_type, "source"),
          eq(searchChunk.document_id, documentId),
          sql`${searchChunk.lifecycle_status} IS NOT 'active'`,
        ),
      )
      .orderBy(searchChunk.chunk_index);
  }

  async markChunksEmbedded(documentId: string, ids: readonly string[]): Promise<void> {
    await this.database
      .update(searchChunk)
      .set({ lifecycle_status: "active", updated_at: keepValue(searchChunk.updated_at) })
      .where(
        and(
          eq(searchChunk.document_type, "source"),
          eq(searchChunk.document_id, documentId),
          inArray(searchChunk.id, sql`(SELECT value FROM json_each(${JSON.stringify(ids)}))`),
        ),
      );
  }

  lexical(scope: KnowledgeScope, query: string): Promise<KnowledgePassage[]> {
    const indexed = indexedResources(this.database);

    return this.database
      .select(passageColumns(indexed))
      .from(sql`search_fts`)
      .innerJoin(searchChunk, sql`${searchChunk}.rowid = search_fts.rowid`)
      .innerJoin(searchDocument, chunkDocument)
      .innerJoin(indexed, isCurrent(indexed))
      .where(
        and(
          sql`search_fts MATCH ${query}`,
          matchesScope(this.database, indexed, scope),
          isRetrievable(indexed),
          inArray(searchDocument.status, ["lexical", "active"]),
        ),
      )
      .orderBy(sql`bm25(search_fts, 3.0, 1.0)`, searchChunk.id)
      .limit(30);
  }

  hydrate(
    scope: KnowledgeScope,
    vectorIds: string[],
    activeOnly = false,
  ): Promise<KnowledgePassage[]> {
    const indexed = indexedResources(this.database);

    return this.database
      .select(passageColumns(indexed))
      .from(searchChunk)
      .innerJoin(
        searchDocument,
        and(
          chunkDocument,
          inArray(searchDocument.status, activeOnly ? ["active"] : ["lexical", "active"]),
        ),
      )
      .innerJoin(indexed, isCurrent(indexed))
      .where(
        and(
          matchesScope(this.database, indexed, scope),
          isRetrievable(indexed),
          isInList(searchChunk.id, vectorIds),
        ),
      );
  }

  getTargets(scope: KnowledgeScope): Promise<{ target: string; userId: number }[]> {
    const indexed = indexedResources(this.database);

    return this.database
      .selectDistinct({
        target: requiredColumn(searchDocument.target),
        userId: requiredColumn(searchDocument.user_id),
      })
      .from(searchDocument)
      .innerJoin(indexed, isCurrent(indexed))
      .where(
        and(
          matchesScope(this.database, indexed, {
            userId: scope.userId,
            projectId: scope.projectId,
          }),
          eq(searchDocument.status, "active"),
        ),
      )
      .limit(9);
  }

  stale(resourceType: IndexedResourceType, sourceId: string): Promise<KnowledgeIndexDocument[]> {
    return this.database
      .select(knowledgeIndexDocumentColumns)
      .from(searchDocument)
      .where(
        and(
          eq(searchDocument.document_type, "source"),
          eq(searchDocument.resource_type, resourceType),
          eq(searchDocument.source_id, sourceId),
          eq(searchDocument.status, "stale"),
        ),
      );
  }

  chunks(documentId: string): Promise<{ id: string; content: string; chunk_index: number }[]> {
    return this.database
      .select({
        id: searchChunk.id,
        content: searchChunk.content,
        chunk_index: searchChunk.chunk_index,
      })
      .from(searchChunk)
      .where(and(eq(searchChunk.document_type, "source"), eq(searchChunk.document_id, documentId)))
      .orderBy(searchChunk.chunk_index);
  }

  async removeStale(documentId: string, token: string): Promise<void> {
    await this.database
      .delete(searchDocument)
      .where(
        and(
          eq(searchDocument.document_type, "source"),
          eq(searchDocument.id, documentId),
          eq(searchDocument.status, "stale"),
          eq(searchDocument.lease_token, token),
        ),
      );
  }

  maintenance({
    semantic,
    platformEmbeddings,
    semanticPlanIds,
  }: {
    semantic: boolean;
    platformEmbeddings: boolean;
    semanticPlanIds: readonly string[];
  }): Promise<KnowledgeIndexCandidate[]> {
    const s = indexedResources(this.database);

    return this.database.all<KnowledgeIndexCandidate>(sql`WITH candidates AS (
         SELECT s.resource_type, s.id, s.created_by_user_id AS user_id, s.project_id,
           d.status AS document_status FROM ${s}
         LEFT JOIN search_document d ON d.document_type = 'source' AND d.resource_type = s.resource_type
           AND d.source_id = s.id AND d.source_revision = s.search_revision
         WHERE s.status = 'available' AND ${sourceIsVisible(s)}
           AND ((s.resource_type = 'source' AND s.kind != 'memory')
             OR (s.resource_type = 'output' AND s.kind IN (SELECT value
               FROM json_each(${JSON.stringify(INDEXED_OUTPUT_KINDS)})))
             OR (s.resource_type = 'memory' AND s.kind IN (SELECT value
               FROM json_each(${JSON.stringify(INDEXED_MEMORY_KINDS)}))))
           AND length(trim(COALESCE(s.content, ''))) > 0 AND (d.id IS NULL
             OR (${semantic ? 1 : 0} = 1 AND d.status = 'lexical'))
         UNION SELECT resource_type, source_id AS id, user_id, project_id, status AS document_status
           FROM search_document WHERE document_type = 'source' AND status = 'stale'),
       resolved AS (
       SELECT c.resource_type, c.id, c.document_status,
         (SELECT id FROM project WHERE id = c.project_id) AS project_id,
         (SELECT r.search_revision FROM resource r WHERE r.resource_type = c.resource_type AND r.id = c.id) AS search_revision,
         COALESCE(
           (SELECT wm.user_id FROM resource_grant wm JOIN project p ON wm.kind = 'membership' AND p.workspace_id = wm.workspace_id
            WHERE p.id = c.project_id AND wm.user_id = c.user_id LIMIT 1),
           (SELECT wm.user_id FROM resource_grant wm JOIN project p ON wm.kind = 'membership' AND p.workspace_id = wm.workspace_id
            WHERE p.id = c.project_id ORDER BY CASE WHEN wm.role = 'owner' THEN 1
              WHEN wm.role = 'admin' THEN 2 ELSE 3 END LIMIT 1),
           (SELECT id FROM user WHERE id = c.user_id)
         ) AS user_id
       FROM candidates c
       WHERE NOT EXISTS (SELECT 1 FROM search_document leased WHERE leased.document_type = 'source'
           AND leased.resource_type = c.resource_type AND leased.source_id = c.id AND leased.lease_expires_at >= CURRENT_TIMESTAMP)
       AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.task_type = 'source_knowledge_index'
         AND t.status IN ('pending', 'queued', 'running')
         AND json_extract(t.task_data, '$.sourceId') = c.id))
       SELECT r.resource_type, r.id, r.project_id, r.search_revision, r.user_id FROM resolved r
       WHERE r.document_status IS NOT 'lexical' OR EXISTS (SELECT 1 FROM user u
         WHERE u.id = r.user_id AND u.plan_id IN (SELECT value FROM json_each(${JSON.stringify(semanticPlanIds)}))
         AND (${platformEmbeddings ? 1 : 0} = 1 OR EXISTS (SELECT 1 FROM scoped_configuration c
           WHERE c.kind = 'provider' AND c.user_id = u.id AND c.target_id = ${WORKERS_EMBEDDING_PROVIDER}
             AND c.encrypted_value IS NOT NULL)))
       LIMIT 100`);
  }
}

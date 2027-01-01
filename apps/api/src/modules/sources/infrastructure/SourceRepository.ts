import {
  KNOWLEDGE_FEED_METADATA_KEY,
  type SourceCollectionKind,
  type SourceGenerationType,
  type SourceKind,
  type SourceStatus,
  type SourceContentSummary,
  SOURCE_SUMMARY_METADATA_KEY,
} from "@ngriffin_uk/polychat-schemas";
import { generateId, hasDefinedValue } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import {
  type SQL,
  and,
  desc,
  eq,
  getTableColumns,
  gt,
  inArray,
  isNotNull,
  isNull,
  notExists,
  sql,
  count,
  or,
} from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { resourceScope, sourceColumns } from "~/infrastructure/database/resource-storage";
import {
  projectTaskIntegration,
  resource,
  resourceCollection,
  resourceLink,
  conversation,
} from "~/infrastructure/database/schema";
import { keepValue, typedColumn } from "~/infrastructure/database/sql";

import { sourceIsVisible } from "./source-visibility";

const sourceCollectionColumns = {
  ...getTableColumns(resourceCollection),
  settings: typedColumn<SourceCollectionRecord["settings"]>(resourceCollection.settings),
};

export interface SourceRecord {
  id: string;
  created_by_user_id: number;
  project_id: string | null;
  conversation_id: string | null;
  connection_id: string | null;
  kind: SourceKind;
  title: string;
  status: SourceStatus;
  content: string | null;
  provider: string | null;
  external_uri: string | null;
  vector_id: string | null;
  metadata: string;
  storage_key: string | null;
  mime_type: string | null;
  filename: string | null;
  byte_size: number | null;
  revision: number;
  created_at: string;
  updated_at: string | null;
}

const {
  content: _content,
  search_revision: _searchRevision,
  ...sourceSummaryColumns
} = sourceColumns;

const isSource = eq(resource.resource_type, "source");
const outputLink = alias(resourceLink, "output_link");
const FEED_PUBLISHED_AT_PATH = `$.${KNOWLEDGE_FEED_METADATA_KEY}.publishedAt`;

function isPersonalSource(userId: number): SQL | undefined {
  return and(eq(resource.created_by_user_id, userId), isNull(resource.project_id));
}

export type SourceSummaryRecord = Omit<SourceRecord, "content">;

export interface CreateMemorySourceRecord {
  createdByUserId: number;
  projectId?: string | null;
  conversationId?: string | null;
  title: string;
  status: SourceStatus;
  content: string;
  provider: string;
  vectorId: string;
  metadata: Record<string, unknown>;
}

export interface SourceCollectionRecord {
  id: string;
  created_by_user_id: number;
  project_id: string | null;
  title: string;
  description: string | null;
  kind: SourceCollectionKind;
  feed_token_hash: string | null;
  settings: string | null;
  created_at: string;
  updated_at: string | null;
  source_count?: number;
  output_count?: number;
}

export interface SourceSummaryFilters {
  kind?: SourceKind;
  generation?: SourceGenerationType;
}

export interface SourceFileRecord {
  storageKey: string;
  mimeType: string;
  filename: string | null;
  byteSize: number | null;
}

export class SourceRepository extends BaseRepository {
  async insertMemorySource(input: CreateMemorySourceRecord): Promise<SourceRecord> {
    const memory = await this.database
      .insert(resource)
      .values({
        resource_type: "source",
        id: generateId(),
        created_by_user_id: input.createdByUserId,
        ...resourceScope(input.createdByUserId, input.projectId),
        conversation_id: input.conversationId ?? null,
        kind: "memory",
        title: input.title,
        status: input.status,
        content: input.content,
        provider: input.provider,
        vector_id: input.vectorId,
        metadata: input.metadata,
      })
      .returning(sourceColumns)
      .get();

    if (!memory) {
      throw new AssistantError("Failed to create memory", ErrorType.DATABASE_ERROR);
    }

    return memory;
  }

  async getSource(sourceId: string): Promise<SourceRecord | null> {
    return this.selectOne(eq(resource.id, sourceId));
  }

  async getSourcesByIds(sourceIds: readonly string[]): Promise<SourceRecord[]> {
    return this.selectInChunks(sourceIds, (page) =>
      this.database
        .select(sourceColumns)
        .from(resource)
        .where(and(isSource, inArray(resource.id, page), sourceIsVisible(resource))),
    );
  }

  async getSourceByVectorId(vectorId: string): Promise<SourceRecord | null> {
    return this.selectOne(eq(resource.vector_id, vectorId));
  }

  async getPersonalSource(userId: number, sourceId: string): Promise<SourceRecord | null> {
    return this.selectOne(and(eq(resource.id, sourceId), isPersonalSource(userId)));
  }

  async getProjectSource(projectId: string, sourceId: string): Promise<SourceRecord | null> {
    return this.selectOne(and(eq(resource.id, sourceId), eq(resource.project_id, projectId)));
  }

  async listPersonalSources(userId: number, kind?: SourceKind): Promise<SourceRecord[]> {
    return this.selectMany(isPersonalSource(userId), kind);
  }

  async listProjectSources(projectId: string, kind?: SourceKind): Promise<SourceRecord[]> {
    return this.selectMany(eq(resource.project_id, projectId), kind);
  }

  async listPersonalSourceSummaries(
    userId: number,
    filters: SourceSummaryFilters = {},
  ): Promise<SourceSummaryRecord[]> {
    return this.selectSummaries(isPersonalSource(userId), filters);
  }

  listFeedArticleIds(
    scope: { userId: number; projectId: string | null },
    publishedSince: string,
  ): Promise<{ id: string }[]> {
    const publishedAt = sql`json_extract(${resource.metadata}, ${FEED_PUBLISHED_AT_PATH})`;

    return this.database
      .select({ id: resource.id })
      .from(resource)
      .where(
        and(
          isSource,
          eq(resource.kind, "url"),
          eq(resource.status, "available"),
          scope.projectId === null
            ? isPersonalSource(scope.userId)
            : eq(resource.project_id, scope.projectId),
          sql`json_type(${resource.metadata}, ${FEED_PUBLISHED_AT_PATH}) = 'text'`,
          sql`${publishedAt} >= ${publishedSince}`,
          sourceIsVisible(resource),
        ),
      )
      .orderBy(desc(publishedAt))
      .limit(500);
  }

  async listProjectSourceSummaries(
    projectId: string,
    filters: SourceSummaryFilters = {},
  ): Promise<SourceSummaryRecord[]> {
    return this.selectSummaries(eq(resource.project_id, projectId), filters);
  }

  async updateSource(
    sourceId: string,
    updates: {
      title?: string;
      status?: SourceStatus;
      metadata?: Record<string, unknown>;
    },
  ): Promise<void> {
    if (!hasDefinedValue(updates)) {
      return;
    }

    await this.database
      .update(resource)
      .set({ title: updates.title, status: updates.status, metadata: updates.metadata })
      .where(and(isSource, eq(resource.id, sourceId)));
  }

  async setSourceSummary(sourceId: string, summary: SourceContentSummary): Promise<void> {
    await this.database
      .update(resource)
      .set({
        metadata: sql`json_set(COALESCE(${resource.metadata}, '{}'),
          ${`$.${SOURCE_SUMMARY_METADATA_KEY}`}, json(${JSON.stringify(summary)}))`,
        updated_at: keepValue(resource.updated_at),
      })
      .where(
        and(
          isSource,
          eq(resource.id, sourceId),
          sql`json_extract(${resource.metadata}, '$.immutableSnapshot') IS NOT 1`,
          notExists(
            this.database
              .select({ found: sql`1` })
              .from(projectTaskIntegration)
              .where(eq(projectTaskIntegration.source_id, resource.id)),
          ),
        ),
      );
  }

  async attachSourceFile(
    sourceId: string,
    file: SourceFileRecord,
    updates: { status?: SourceStatus; metadata?: Record<string, unknown> } = {},
  ): Promise<void> {
    await this.database
      .update(resource)
      .set({
        storage_key: file.storageKey,
        mime_type: file.mimeType,
        filename: file.filename,
        byte_size: file.byteSize,
        ...updates,
      })
      .where(and(isSource, eq(resource.id, sourceId)));
  }

  async transitionSourceStatus(
    sourceId: string,
    expectedStatuses: SourceStatus[],
    status: SourceStatus,
  ): Promise<boolean> {
    if (expectedStatuses.length === 0) {
      return false;
    }

    const result = await this.database
      .update(resource)
      .set({ status })
      .where(and(isSource, eq(resource.id, sourceId), inArray(resource.status, expectedStatuses)));

    return (result.meta.changes ?? 0) >= 1;
  }

  async updateCollection(
    collectionId: string,
    updates: { title?: string; description?: string | null; settings?: Record<string, unknown> },
  ): Promise<void> {
    if (!hasDefinedValue(updates)) {
      return;
    }

    await this.database
      .update(resourceCollection)
      .set({ title: updates.title, description: updates.description, settings: updates.settings })
      .where(
        and(
          eq(resourceCollection.collection_type, "source"),
          eq(resourceCollection.id, collectionId),
        ),
      );
  }

  async deleteSource(sourceId: string): Promise<void> {
    await this.database.delete(resource).where(and(isSource, eq(resource.id, sourceId)));
  }

  async createCollection(input: {
    createdByUserId: number;
    projectId?: string | null;
    title: string;
    description?: string | null;
    kind?: SourceCollectionKind;
  }): Promise<SourceCollectionRecord> {
    const collection =
      (await this.database
        .insert(resourceCollection)
        .values({
          collection_type: "source",
          id: generateId(),
          created_by_user_id: input.createdByUserId,
          project_id: input.projectId ?? null,
          title: input.title,
          description: input.description ?? null,
          kind: input.kind ?? "general",
        })
        .returning(sourceCollectionColumns)
        .get()) ?? null;

    if (!collection) {
      throw new AssistantError("Failed to create source collection", ErrorType.DATABASE_ERROR);
    }

    return collection;
  }

  async listPersonalCollections(
    userId: number,
    kinds?: readonly SourceCollectionKind[],
  ): Promise<SourceCollectionRecord[]> {
    return this.listCollections(
      and(eq(resourceCollection.created_by_user_id, userId), isNull(resourceCollection.project_id)),
      kinds,
    );
  }

  async listProjectCollections(
    projectId: string,
    kinds?: readonly SourceCollectionKind[],
  ): Promise<SourceCollectionRecord[]> {
    return this.listCollections(eq(resourceCollection.project_id, projectId), kinds);
  }

  async getCollectionSummary(collectionId: string): Promise<SourceCollectionRecord | null> {
    return (await this.listCollections(eq(resourceCollection.id, collectionId)))[0] ?? null;
  }

  async getCollection(collectionId: string): Promise<SourceCollectionRecord | null> {
    return (
      (await this.database
        .select(sourceCollectionColumns)
        .from(resourceCollection)
        .where(
          and(
            eq(resourceCollection.collection_type, "source"),
            eq(resourceCollection.id, collectionId),
          ),
        )
        .get()) ?? null
    );
  }

  async getProjectContextCollection(projectId: string): Promise<SourceCollectionRecord | null> {
    return (
      (await this.database
        .select(sourceCollectionColumns)
        .from(resourceCollection)
        .where(
          and(
            eq(resourceCollection.collection_type, "source"),
            eq(resourceCollection.project_id, projectId),
            eq(resourceCollection.kind, "context"),
          ),
        )
        .get()) ?? null
    );
  }

  async ensureProjectContextCollection(params: {
    projectId: string;
    createdByUserId: number;
  }): Promise<SourceCollectionRecord> {
    const id = `project-context:${params.projectId}`;

    await this.database
      .insert(resourceCollection)
      .values({
        id,
        created_by_user_id: params.createdByUserId,
        project_id: params.projectId,
        title: "Project context",
        description: "Sources attached to new project conversations.",
        kind: "context",
      })
      .onConflictDoNothing();
    const collection = await this.getCollection(id);

    if (!collection) {
      throw new AssistantError(
        "Failed to create project context collection",
        ErrorType.DATABASE_ERROR,
      );
    }

    return collection;
  }

  async listPersonalPagesByExternalUri(
    metadataKey: string,
    externalUris: readonly string[],
  ): Promise<SourceRecord[]> {
    return this.selectInChunks(externalUris, (chunk) =>
      this.database
        .select(sourceColumns)
        .from(resource)
        .where(
          and(
            isSource,
            inArray(resource.external_uri, chunk),
            eq(resource.kind, "url"),
            isNull(resource.project_id),
            isNull(resource.connection_id),
            sql`json_type(${resource.metadata}, ${`$.${metadataKey}`}) = 'object'`,
          ),
        )
        .orderBy(desc(resource.updated_at)),
    );
  }

  async listPersonalPagesWithMetadata(
    metadataKey: string,
    page: { after?: string; limit: number },
  ): Promise<SourceRecord[]> {
    return this.database
      .select(sourceColumns)
      .from(resource)
      .where(
        and(
          isSource,
          eq(resource.kind, "url"),
          isNull(resource.project_id),
          isNull(resource.connection_id),
          isNotNull(resource.external_uri),
          sql`json_type(${resource.metadata}, ${`$.${metadataKey}`}) = 'object'`,
          gt(resource.id, page.after ?? ""),
        ),
      )
      .orderBy(resource.id)
      .limit(page.limit);
  }

  async listCollectionSources(collectionId: string): Promise<SourceRecord[]> {
    return this.database
      .select(sourceColumns)
      .from(resource)
      .innerJoin(
        resourceLink,
        and(eq(resourceLink.kind, "source_collection"), eq(resourceLink.source_id, resource.id)),
      )
      .where(and(isSource, eq(resourceLink.collection_id, collectionId), sourceIsVisible(resource)))
      .orderBy(desc(resource.updated_at), desc(resource.created_at));
  }

  async listCollectionSourcesWithMetadata(
    collectionId: string,
    metadataKeys: readonly string[],
  ): Promise<SourceRecord[]> {
    if (metadataKeys.length === 0) {
      return [];
    }

    return this.database
      .select(sourceColumns)
      .from(resource)
      .innerJoin(
        resourceLink,
        and(eq(resourceLink.kind, "source_collection"), eq(resourceLink.source_id, resource.id)),
      )
      .where(
        and(
          isSource,
          eq(resourceLink.collection_id, collectionId),
          sourceIsVisible(resource),
          or(
            ...metadataKeys.map(
              (key) =>
                sql`CASE WHEN json_valid(${resource.metadata}) THEN json_type(${resource.metadata},
                  ${`$.${key}`}) END IS NOT NULL`,
            ),
          ),
        ),
      )
      .orderBy(desc(resource.updated_at), desc(resource.created_at));
  }

  async listCollectionSourceSummaries(collectionId: string): Promise<SourceSummaryRecord[]> {
    return this.database
      .select(sourceSummaryColumns)
      .from(resource)
      .innerJoin(
        resourceLink,
        and(eq(resourceLink.kind, "source_collection"), eq(resourceLink.source_id, resource.id)),
      )
      .where(and(isSource, eq(resourceLink.collection_id, collectionId), sourceIsVisible(resource)))
      .orderBy(desc(resource.created_at));
  }

  async listConversationGroupGenerations(groupId: string): Promise<SourceSummaryRecord[]> {
    return this.database
      .select(sourceSummaryColumns)
      .from(resource)
      .where(
        and(
          isSource,
          inArray(
            resource.conversation_id,
            this.database
              .select({ id: conversation.id })
              .from(conversation)
              .where(eq(conversation.group_id, groupId)),
          ),
          sql`json_type(${resource.metadata}, '$.generation') = 'object'`,
          sourceIsVisible(resource),
        ),
      )
      .orderBy(desc(resource.created_at))
      .limit(100);
  }

  async removeCollectionSource(collectionId: string, sourceId: string): Promise<void> {
    await this.database
      .delete(resourceLink)
      .where(
        and(
          eq(resourceLink.kind, "source_collection"),
          eq(resourceLink.collection_id, collectionId),
          eq(resourceLink.source_id, sourceId),
        ),
      );
  }

  async addCollectionSources(collectionId: string, sourceIds: string[]): Promise<number> {
    if (sourceIds.length === 0) {
      return 0;
    }

    const results = await this.executeStatements(
      sourceIds.map((sourceId) =>
        this.database
          .insert(resourceLink)
          .values({ kind: "source_collection", collection_id: collectionId, source_id: sourceId })
          .onConflictDoNothing(),
      ),
    );

    return results.filter((result) => result.success && result.meta.changes > 0).length;
  }

  async replaceCollectionSources(collectionId: string, sourceIds: string[]): Promise<void> {
    await this.executeStatements([
      this.database
        .delete(resourceLink)
        .where(
          and(
            eq(resourceLink.kind, "source_collection"),
            eq(resourceLink.collection_id, collectionId),
          ),
        ),
      ...sourceIds.map((sourceId) =>
        this.database
          .insert(resourceLink)
          .values({ kind: "source_collection", collection_id: collectionId, source_id: sourceId }),
      ),
    ]);
  }

  async removeSourceFromCollections(sourceId: string): Promise<void> {
    await this.database
      .delete(resourceLink)
      .where(and(eq(resourceLink.kind, "source_collection"), eq(resourceLink.source_id, sourceId)));
  }

  async setCollectionFeedTokenHash(collectionId: string, tokenHash: string | null): Promise<void> {
    await this.database
      .update(resourceCollection)
      .set({ feed_token_hash: tokenHash })
      .where(
        and(
          eq(resourceCollection.collection_type, "source"),
          eq(resourceCollection.id, collectionId),
        ),
      );
  }

  async getCollectionByFeedTokenHash(tokenHash: string): Promise<SourceCollectionRecord | null> {
    return (
      (await this.database
        .select(sourceCollectionColumns)
        .from(resourceCollection)
        .where(
          and(
            eq(resourceCollection.collection_type, "source"),
            eq(resourceCollection.kind, "podcast"),
            eq(resourceCollection.feed_token_hash, tokenHash),
          ),
        )
        .get()) ?? null
    );
  }

  async deleteCollection(collectionId: string): Promise<void> {
    await this.database
      .delete(resourceCollection)
      .where(
        and(
          eq(resourceCollection.collection_type, "source"),
          eq(resourceCollection.id, collectionId),
        ),
      );
  }

  private async selectOne(condition: SQL | undefined): Promise<SourceRecord | null> {
    const source = await this.database
      .select(sourceColumns)
      .from(resource)
      .where(and(isSource, condition, sourceIsVisible(resource)))
      .get();

    return source ?? null;
  }

  private selectMany(condition: SQL | undefined, kind?: SourceKind): Promise<SourceRecord[]> {
    return this.database
      .select(sourceColumns)
      .from(resource)
      .where(
        and(
          isSource,
          condition,
          kind ? eq(resource.kind, kind) : undefined,
          sourceIsVisible(resource),
        ),
      )
      .orderBy(desc(resource.updated_at), desc(resource.created_at));
  }

  private selectSummaries(
    condition: SQL | undefined,
    filters: SourceSummaryFilters,
  ): Promise<SourceSummaryRecord[]> {
    return this.database
      .select(sourceSummaryColumns)
      .from(resource)
      .where(
        and(
          isSource,
          condition,
          filters.kind ? eq(resource.kind, filters.kind) : undefined,
          filters.generation
            ? sql`json_extract(${resource.metadata}, '$.generation.type') = ${filters.generation}`
            : undefined,
          sourceIsVisible(resource),
        ),
      )
      .orderBy(desc(resource.updated_at), desc(resource.created_at));
  }

  private listCollections(
    condition: SQL | undefined,
    kinds?: readonly SourceCollectionKind[],
  ): Promise<SourceCollectionRecord[]> {
    return this.database
      .select({
        ...sourceCollectionColumns,
        source_count: count(resource.id),
        output_count: sql<number>`${this.database
          .select({ value: count() })
          .from(outputLink)
          .where(
            and(
              eq(outputLink.kind, "output_collection"),
              eq(outputLink.collection_id, resourceCollection.id),
            ),
          )}`,
      })
      .from(resourceCollection)
      .leftJoin(
        resourceLink,
        and(
          eq(resourceLink.kind, "source_collection"),
          eq(resourceLink.collection_id, resourceCollection.id),
        ),
      )
      .leftJoin(
        resource,
        and(isSource, eq(resource.id, resourceLink.source_id), sourceIsVisible(resource)),
      )
      .where(
        and(
          eq(resourceCollection.collection_type, "source"),
          condition,
          kinds?.length ? inArray(resourceCollection.kind, kinds) : undefined,
        ),
      )
      .groupBy(resourceCollection.id)
      .orderBy(desc(resourceCollection.updated_at), desc(resourceCollection.created_at));
  }
}

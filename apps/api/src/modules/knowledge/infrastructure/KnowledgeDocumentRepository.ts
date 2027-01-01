import {
  type KnowledgeEnrichmentState,
  type KnowledgeSensitivity,
  type SourceKind,
  type SourceStatus,
  SOURCE_READ_AS_METADATA_KEY,
} from "@ngriffin_uk/polychat-schemas";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { and, eq, notExists, sql, ne } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import type { DatabaseClient } from "~/infrastructure/database/client";
import { resourceScope, sourceColumns } from "~/infrastructure/database/resource-storage";
import { projectTaskIntegration, resource, searchDocument } from "~/infrastructure/database/schema";
import { keepValue } from "~/infrastructure/database/sql";
import { sourceIsVisible } from "~/modules/sources/infrastructure/source-visibility";
import type { SourceRecord } from "~/modules/sources/infrastructure/SourceRepository";

export interface InsertKnowledgeSourceRecord {
  id: string;
  createdByUserId: number;
  projectId: string | null;
  conversationId?: string | null;
  connectionId?: string | null;
  kind: Exclude<SourceKind, "memory">;
  title: string;
  status: SourceStatus;
  content: string | null;
  provider?: string | null;
  externalUri?: string | null;
  vectorId?: string | null;
  metadata: Record<string, unknown>;
  storageKey?: string | null;
  mimeType?: string | null;
  filename?: string | null;
  byteSize?: number | null;
}

export interface ExpiredKnowledgeSource {
  id: string;
  created_by_user_id: number;
  project_id: string | null;
}

function mutableSource(database: DatabaseClient) {
  return and(
    sql`json_extract(${resource.metadata}, '$.immutableSnapshot') IS NOT 1`,
    notExists(
      database
        .select({ found: sql`1` })
        .from(projectTaskIntegration)
        .where(eq(projectTaskIntegration.source_id, resource.id)),
    ),
  );
}

const storedMetadata = sql`COALESCE(${resource.metadata}, '{}')`;

export class KnowledgeDocumentRepository extends BaseRepository {
  async find(sourceId: string): Promise<SourceRecord | null> {
    return (
      (await this.database
        .select(sourceColumns)
        .from(resource)
        .where(and(eq(resource.resource_type, "source"), eq(resource.id, sourceId)))
        .get()) ?? null
    );
  }

  async insert(
    input: InsertKnowledgeSourceRecord,
  ): Promise<{ source: SourceRecord; created: boolean }> {
    const source = await this.database
      .insert(resource)
      .values({
        resource_type: "source",
        id: input.id || generateId(),
        created_by_user_id: input.createdByUserId,
        ...resourceScope(input.createdByUserId, input.projectId),
        conversation_id: input.conversationId ?? null,
        connection_id: input.connectionId ?? null,
        kind: input.kind,
        title: input.title,
        status: input.status,
        content: input.content,
        provider: input.provider ?? null,
        external_uri: input.externalUri ?? null,
        vector_id: input.vectorId ?? null,
        metadata: input.metadata,
        storage_key: input.storageKey ?? null,
        mime_type: input.mimeType ?? null,
        filename: input.filename ?? null,
        byte_size: input.byteSize ?? null,
      })
      .onConflictDoNothing({ target: [resource.resource_type, resource.id] })
      .returning(sourceColumns)
      .get();

    if (source) {
      return { source, created: true };
    }

    const existing = await this.find(input.id);

    if (
      existing &&
      existing.project_id === input.projectId &&
      existing.created_by_user_id === input.createdByUserId
    ) {
      return { source: existing, created: false };
    }

    throw new AssistantError("Failed to create source", ErrorType.DATABASE_ERROR);
  }

  async update(
    sourceId: string,
    updates: {
      title: string;
      status: SourceStatus;
      metadata: Record<string, unknown>;
      content?: string | null;
      externalUri?: string | null;
    },
  ): Promise<void> {
    await this.database
      .update(resource)
      .set({
        title: updates.title,
        status: updates.status,
        metadata: updates.metadata,
        content: updates.content,
        external_uri: updates.externalUri,
      })
      .where(and(eq(resource.resource_type, "source"), eq(resource.id, sourceId)));
  }

  async markBodyChanged(sourceId: string): Promise<void> {
    await this.database.batch([
      this.database
        .update(resource)
        .set({
          search_revision: sql`${resource.search_revision} + 1`,
          updated_at: keepValue(resource.updated_at),
        })
        .where(and(eq(resource.resource_type, "source"), eq(resource.id, sourceId))),
      this.database
        .update(searchDocument)
        .set({ status: "stale", updated_at: keepValue(searchDocument.updated_at) })
        .where(
          and(eq(searchDocument.document_type, "source"), eq(searchDocument.source_id, sourceId)),
        ),
    ]);
  }

  async setEnrichment(
    sourceId: string,
    name: string,
    state: KnowledgeEnrichmentState,
    value?: { key: string; value: unknown },
  ): Promise<boolean> {
    const enrichment = sql`'$.enrichments.' || ${name}, json(${JSON.stringify(state)})`;
    const metadata = value
      ? sql`json_set(${storedMetadata}, ${enrichment}, '$.' || ${value.key}, json(${JSON.stringify(value.value)}))`
      : sql`json_set(${storedMetadata}, ${enrichment})`;
    const result = await this.database
      .update(resource)
      .set({ metadata, updated_at: keepValue(resource.updated_at) })
      .where(
        and(
          eq(resource.resource_type, "source"),
          eq(resource.id, sourceId),
          mutableSource(this.database),
        ),
      );

    return result.meta.changes === 1;
  }

  async setReadAs(sourceIds: readonly string[], readAs: string): Promise<void> {
    if (sourceIds.length === 0) {
      return;
    }

    await this.executeStatements(
      sourceIds.map((sourceId) =>
        this.database
          .update(resource)
          .set({
            metadata: sql`json_set(${storedMetadata}, ${`$.${SOURCE_READ_AS_METADATA_KEY}`}, ${readAs})`,
            updated_at: keepValue(resource.updated_at),
          })
          .where(
            and(
              eq(resource.resource_type, "source"),
              eq(resource.id, sourceId),
              mutableSource(this.database),
            ),
          ),
      ),
    );
  }

  async setControls(
    sourceId: string,
    controls: {
      retrieval?: "included" | "excluded";
      expiresAt?: string | null;
      sensitivity?: KnowledgeSensitivity | null;
    },
  ): Promise<void> {
    const statements = [];

    if (controls.retrieval !== undefined) {
      statements.push(
        this.database
          .update(resource)
          .set({
            metadata:
              controls.retrieval === "excluded"
                ? sql`json_set(${storedMetadata}, '$.retrieval', 'excluded')`
                : sql`json_remove(${storedMetadata}, '$.retrieval')`,
            updated_at: keepValue(resource.updated_at),
          })
          .where(
            and(
              eq(resource.resource_type, "source"),
              eq(resource.id, sourceId),
              mutableSource(this.database),
            ),
          ),
      );
    }

    if (controls.expiresAt !== undefined) {
      statements.push(
        this.database
          .update(resource)
          .set({
            metadata:
              controls.expiresAt === null
                ? sql`json_remove(${storedMetadata}, '$.expiresAt')`
                : sql`json_set(${storedMetadata}, '$.expiresAt', ${controls.expiresAt})`,
            updated_at: keepValue(resource.updated_at),
          })
          .where(
            and(
              eq(resource.resource_type, "source"),
              eq(resource.id, sourceId),
              mutableSource(this.database),
            ),
          ),
      );
    }

    if (controls.sensitivity !== undefined) {
      statements.push(
        this.database
          .update(resource)
          .set({ sensitivity: controls.sensitivity, updated_at: keepValue(resource.updated_at) })
          .where(and(eq(resource.resource_type, "source"), eq(resource.id, sourceId))),
      );
    }

    if (statements.length > 0) {
      await this.executeStatements(statements);
    }
  }

  listExpired(limit = 100): Promise<ExpiredKnowledgeSource[]> {
    return this.database
      .select({
        id: resource.id,
        created_by_user_id: resource.created_by_user_id,
        project_id: resource.project_id,
      })
      .from(resource)
      .where(
        and(
          eq(resource.resource_type, "source"),
          ne(resource.kind, "memory"),
          sql`json_type(${resource.metadata}, '$.expiresAt') = 'text'`,
          sql`json_extract(${resource.metadata}, '$.expiresAt') <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
          sql`json_extract(${resource.metadata}, '$.immutableSnapshot') IS NOT 1`,
          sourceIsVisible(resource),
        ),
      )
      .limit(limit);
  }

  async getSensitivity(
    sourceId: string,
  ): Promise<{ sensitivity: KnowledgeSensitivity | null } | null> {
    return (
      (await this.database
        .select({ sensitivity: resource.sensitivity })
        .from(resource)
        .where(and(eq(resource.resource_type, "source"), eq(resource.id, sourceId)))
        .get()) ?? null
    );
  }
}

import type { KnowledgeRelation, KnowledgeRelationKind } from "@ngriffin_uk/polychat-schemas";
import { and, eq, inArray, ne, notInArray, sql, desc, isNull, or } from "drizzle-orm";
import { alias, type SQLiteColumn } from "drizzle-orm/sqlite-core";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { resource, resourceCollection, resourceLink } from "~/infrastructure/database/schema";
import {
  currentTimestamp,
  isInList,
  requiredColumn,
  typedColumn,
} from "~/infrastructure/database/sql";
import { sourceIsVisible } from "~/modules/sources/infrastructure/source-visibility";

const origin = alias(resource, "origin");
const related = alias(resource, "related");

export type ClassificationCollectionKind = "topic" | "entity";

export interface KnowledgeLinkScope {
  userId: number;
  projectId: string | null;
}

export interface ClassificationCollection {
  id: string;
  kind: ClassificationCollectionKind;
  title: string;
  description: string | null;
}

export interface SourceCollectionMembership {
  id: string;
  title: string;
  kind: string;
}

function inScope(
  table: { project_id: SQLiteColumn; created_by_user_id: SQLiteColumn },
  scope: KnowledgeLinkScope,
) {
  return scope.projectId
    ? eq(table.project_id, scope.projectId)
    : and(isNull(table.project_id), eq(table.created_by_user_id, scope.userId));
}

export class KnowledgeLinkRepository extends BaseRepository {
  async ensureClassificationCollections(
    scope: KnowledgeLinkScope,
    collections: readonly ClassificationCollection[],
  ): Promise<void> {
    if (collections.length === 0) {
      return;
    }

    await this.executeStatements(
      collections.map((collection) =>
        this.database
          .insert(resourceCollection)
          .values({
            id: collection.id,
            collection_type: "source",
            created_by_user_id: scope.userId,
            project_id: scope.projectId,
            title: collection.title,
            description: collection.description,
            kind: collection.kind,
          })
          .onConflictDoNothing(),
      ),
    );
  }

  listClassificationTitles(
    scope: KnowledgeLinkScope,
    kind: ClassificationCollectionKind,
  ): Promise<{ title: string }[]> {
    return this.database
      .select({ title: resourceCollection.title })
      .from(resourceCollection)
      .where(
        and(
          eq(resourceCollection.collection_type, "source"),
          eq(resourceCollection.kind, kind),
          inScope(resourceCollection, scope),
        ),
      )
      .orderBy(desc(resourceCollection.updated_at))
      .limit(200);
  }

  async replaceClassificationLinks(
    sourceId: string,
    collectionIds: readonly string[],
  ): Promise<void> {
    await this.executeStatements([
      this.database.delete(resourceLink).where(
        and(
          eq(resourceLink.kind, "source_collection"),
          eq(resourceLink.source_id, sourceId),
          inArray(
            resourceLink.collection_id,
            this.database
              .select({ id: resourceCollection.id })
              .from(resourceCollection)
              .where(inArray(resourceCollection.kind, ["topic", "entity"])),
          ),
          notInArray(
            resourceLink.collection_id,
            sql`(SELECT value FROM json_each(${JSON.stringify(collectionIds)}))`,
          ),
        ),
      ),
      ...collectionIds.map((collectionId) =>
        this.database
          .insert(resourceLink)
          .values({ kind: "source_collection", collection_id: collectionId, source_id: sourceId })
          .onConflictDoNothing(),
      ),
      this.database
        .update(resourceCollection)
        .set({ updated_at: currentTimestamp })
        .where(isInList(resourceCollection.id, collectionIds)),
    ]);
  }

  listSourceCollections(sourceId: string): Promise<SourceCollectionMembership[]> {
    return this.database
      .select({
        id: resourceCollection.id,
        title: resourceCollection.title,
        kind: resourceCollection.kind,
      })
      .from(resourceLink)
      .innerJoin(resourceCollection, eq(resourceCollection.id, resourceLink.collection_id))
      .where(and(eq(resourceLink.kind, "source_collection"), eq(resourceLink.source_id, sourceId)))
      .orderBy(resourceCollection.kind, resourceCollection.title);
  }

  findByContentHash(
    scope: KnowledgeLinkScope,
    contentHash: string,
    excludeId: string,
  ): Promise<{ id: string }[]> {
    return this.database
      .select({ id: resource.id })
      .from(resource)
      .where(
        and(
          eq(resource.resource_type, "source"),
          eq(resource.scope_id, scope.projectId ?? String(scope.userId)),
          sql`json_extract(${resource.metadata}, '$.enrichments.relate.contentHash') = ${contentHash}`,
          ne(resource.id, excludeId),
        ),
      )
      .limit(20);
  }

  existingInScope(scope: KnowledgeLinkScope, ids: readonly string[]): Promise<{ id: string }[]> {
    if (ids.length === 0) {
      return Promise.resolve([]);
    }

    return this.database
      .select({ id: resource.id })
      .from(resource)
      .where(
        and(
          eq(resource.resource_type, "source"),
          isInList(resource.id, ids),
          inScope(resource, scope),
          sourceIsVisible(resource),
        ),
      );
  }

  async replaceRelations(
    sourceId: string,
    relations: readonly { relatedSourceId: string; relation: KnowledgeRelationKind }[],
  ): Promise<void> {
    await this.executeStatements([
      this.database
        .delete(resourceLink)
        .where(and(eq(resourceLink.kind, "source_relation"), eq(resourceLink.source_id, sourceId))),
      ...relations
        .filter((relation) => relation.relatedSourceId !== sourceId)
        .map((relation) =>
          this.database
            .insert(resourceLink)
            .values({
              kind: "source_relation",
              source_id: sourceId,
              related_source_id: relation.relatedSourceId,
              relation: relation.relation,
            })
            .onConflictDoNothing(),
        ),
    ]);
  }

  listRelations(sourceId: string): Promise<KnowledgeRelation[]> {
    return this.database
      .select({
        sourceId: requiredColumn(resourceLink.source_id),
        relatedSourceId: requiredColumn(resourceLink.related_source_id),
        relation: typedColumn<KnowledgeRelation["relation"]>(resourceLink.relation),
        title: sql<
          KnowledgeRelation["title"]
        >`CASE WHEN ${resourceLink.source_id} = ${sourceId} THEN ${related.title} ELSE ${origin.title} END`,
      })
      .from(resourceLink)
      .innerJoin(
        origin,
        and(eq(origin.resource_type, "source"), eq(origin.id, resourceLink.source_id)),
      )
      .innerJoin(
        related,
        and(eq(related.resource_type, "source"), eq(related.id, resourceLink.related_source_id)),
      )
      .where(
        and(
          eq(resourceLink.kind, "source_relation"),
          or(eq(resourceLink.source_id, sourceId), eq(resourceLink.related_source_id, sourceId)),
          sourceIsVisible(origin),
          sourceIsVisible(related),
        ),
      )
      .orderBy(desc(resourceLink.created_at))
      .limit(50);
  }
}

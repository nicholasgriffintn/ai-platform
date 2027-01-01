import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { and, desc, eq, sql } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { resource, resourceRevision } from "~/infrastructure/database/schema";
import { requiredColumn } from "~/infrastructure/database/sql";

export type SourceRevisionOperation = "created" | "updated" | "restored";

export interface SourceRevisionRecord {
  id: string;
  revision: number;
  title: string;
  content: string;
  operation: SourceRevisionOperation;
  restored_from_revision: number | null;
  created_by_user_id: number;
  created_at: string;
}

export interface SourceRevisionSnapshot {
  title: string;
  content: string;
  userId: number;
}

export interface AdvanceSourceRevision {
  sourceId: string;
  expectedRevision: number;
  snapshot: SourceRevisionSnapshot | null;
  operation: Exclude<SourceRevisionOperation, "created">;
  editSession?: string;
  restoredFromRevision?: number;
}

const revisionColumns = {
  id: resourceRevision.id,
  revision: resourceRevision.revision,
  title: requiredColumn(resourceRevision.title),
  content: requiredColumn(resourceRevision.text_content),
  operation: requiredColumn(resourceRevision.operation),
  restored_from_revision: resourceRevision.restored_from_revision,
  created_by_user_id: requiredColumn(resourceRevision.created_by_user_id),
  created_at: resourceRevision.created_at,
};

export class SourceRevisionRepository extends BaseRepository {
  list(sourceId: string): Promise<SourceRevisionRecord[]> {
    return this.database
      .select(revisionColumns)
      .from(resourceRevision)
      .where(
        and(eq(resourceRevision.resource_type, "source"), eq(resourceRevision.source_id, sourceId)),
      )
      .orderBy(desc(resourceRevision.revision));
  }

  async get(sourceId: string, revision: number): Promise<SourceRevisionRecord | null> {
    return (
      (await this.database
        .select(revisionColumns)
        .from(resourceRevision)
        .where(
          and(
            eq(resourceRevision.resource_type, "source"),
            eq(resourceRevision.source_id, sourceId),
            eq(resourceRevision.revision, revision),
          ),
        )
        .get()) ?? null
    );
  }

  async recordBaseline(
    sourceId: string,
    revision: number,
    snapshot: SourceRevisionSnapshot,
    createdAt: string,
  ): Promise<void> {
    await this.database.run(sql`INSERT INTO resource_revision
         (resource_type, id, source_id, revision, title, text_content, operation, created_by_user_id, created_at)
       SELECT 'source', ${generateId()}, ${sourceId}, ${revision}, ${snapshot.title},
         ${snapshot.content}, 'created', ${snapshot.userId}, ${createdAt}
       WHERE NOT EXISTS (SELECT 1 FROM resource_revision WHERE resource_type = 'source' AND source_id = ${sourceId})`);
  }

  async advance(input: AdvanceSourceRevision): Promise<number | null> {
    const nextRevision = input.expectedRevision + 1;
    const claim = this.database
      .update(resource)
      .set({ revision: nextRevision })
      .where(
        and(
          eq(resource.resource_type, "source"),
          eq(resource.id, input.sourceId),
          eq(resource.revision, input.expectedRevision),
        ),
      );
    const claimed = input.snapshot
      ? (await this.database.batch([claim, this.prepareSnapshot(input, input.snapshot)]))[0]
      : await claim;

    return claimed.meta.changes ? nextRevision : null;
  }

  private prepareSnapshot(input: AdvanceSourceRevision, snapshot: SourceRevisionSnapshot) {
    return this.database.run(sql`INSERT INTO resource_revision
        (resource_type, id, source_id, revision, title, text_content, operation, restored_from_revision, created_by_user_id, operation_id)
      SELECT 'source', ${generateId()}, ${input.sourceId}, ${input.expectedRevision + 1},
        ${snapshot.title}, ${snapshot.content},
        ${input.operation}, ${input.restoredFromRevision ?? null}, ${snapshot.userId}, ${input.editSession ?? null}
      WHERE changes() > 0
      ON CONFLICT(source_id, operation_id) WHERE source_id IS NOT NULL AND operation_id IS NOT NULL
      DO UPDATE SET revision = excluded.revision, title = excluded.title,
        text_content = excluded.text_content, created_at = CURRENT_TIMESTAMP`);
  }
}

import { type SQL, and, asc, eq, sql, desc, isNull } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { resourceCollection, conversation } from "~/infrastructure/database/schema";
import { requiredColumn, typedColumn } from "~/infrastructure/database/sql";

export interface NotebookRecord {
  id: string;
  owner_user_id: number | null;
  project_id: string | null;
  title: string;
  normalised_name: string;
  instructions: string | null;
  settings: string | null;
  guide: string | null;
  created_by_user_id: number;
  created_at: string;
  updated_at: string | null;
}

export interface NotebookConversationRecord {
  id: string;
  title: string | null;
  updated_at: string | null;
}

export interface NotebookChanges {
  title?: string;
  instructions?: string;
  settings?: Record<string, unknown>;
}

const notebookColumns = {
  id: resourceCollection.id,
  owner_user_id: resourceCollection.owner_user_id,
  project_id: resourceCollection.project_id,
  title: resourceCollection.title,
  normalised_name: requiredColumn(resourceCollection.normalised_name),
  instructions: resourceCollection.instructions,
  settings: typedColumn<NotebookRecord["settings"]>(resourceCollection.settings),
  guide: typedColumn<NotebookRecord["guide"]>(resourceCollection.guide),
  created_by_user_id: resourceCollection.created_by_user_id,
  created_at: resourceCollection.created_at,
  updated_at: resourceCollection.updated_at,
};

export class NotebookRepository extends BaseRepository {
  async getNotebook(notebookId: string): Promise<NotebookRecord | null> {
    return (
      (await this.database
        .select(notebookColumns)
        .from(resourceCollection)
        .where(
          and(
            eq(resourceCollection.collection_type, "conversation"),
            eq(resourceCollection.id, notebookId),
          ),
        )
        .get()) ?? null
    );
  }

  async listPersonalNotebooks(userId: number): Promise<NotebookRecord[]> {
    return this.database
      .select(notebookColumns)
      .from(resourceCollection)
      .where(
        and(
          eq(resourceCollection.collection_type, "conversation"),
          eq(resourceCollection.owner_user_id, userId),
        ),
      )
      .orderBy(asc(resourceCollection.normalised_name), asc(resourceCollection.id));
  }

  async listProjectNotebooks(projectId: string): Promise<NotebookRecord[]> {
    return this.database
      .select(notebookColumns)
      .from(resourceCollection)
      .where(
        and(
          eq(resourceCollection.collection_type, "conversation"),
          eq(resourceCollection.project_id, projectId),
        ),
      )
      .orderBy(asc(resourceCollection.normalised_name), asc(resourceCollection.id));
  }

  async updateNotebook(notebookId: string, changes: NotebookChanges): Promise<boolean> {
    const assignments: SQL[] = [];

    if (changes.title !== undefined) {
      assignments.push(
        sql`title = ${changes.title}`,
        sql`normalised_name = ${changes.title.toLowerCase()}`,
      );
    }

    if (changes.instructions !== undefined) {
      assignments.push(sql`instructions = ${changes.instructions}`);
    }

    if (changes.settings !== undefined) {
      assignments.push(sql`settings = ${JSON.stringify(changes.settings)}`);
    }

    if (assignments.length === 0) {
      return true;
    }

    const result = await this.database.run(
      sql`UPDATE OR IGNORE ${resourceCollection}
          SET ${sql.join(assignments, sql`, `)}, updated_at = CURRENT_TIMESTAMP
          WHERE ${resourceCollection.collection_type} = 'conversation' AND ${resourceCollection.id} = ${notebookId}`,
    );

    return result.meta.changes === 1;
  }

  async setGuide(notebookId: string, guide: Record<string, unknown>): Promise<void> {
    await this.database
      .update(resourceCollection)
      .set({ guide: guide })
      .where(
        and(
          eq(resourceCollection.collection_type, "conversation"),
          eq(resourceCollection.id, notebookId),
        ),
      );
  }

  async listConversations(notebook: NotebookRecord): Promise<NotebookConversationRecord[]> {
    return this.database
      .select({
        id: conversation.id,
        title: conversation.title,
        updated_at: conversation.updated_at,
      })
      .from(conversation)
      .where(
        and(
          eq(conversation.group_id, notebook.id),
          notebook.project_id
            ? eq(conversation.project_id, notebook.project_id)
            : and(
                isNull(conversation.project_id),
                sql`${conversation.user_id} = ${notebook.owner_user_id}`,
              ),
          sql`COALESCE(${conversation.is_archived}, 0) = 0`,
        ),
      )
      .orderBy(desc(conversation.updated_at))
      .limit(100);
  }
}

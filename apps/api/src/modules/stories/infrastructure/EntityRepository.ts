import type { StoryEntityKind, StoryEntityRole } from "@ngriffin_uk/polychat-schemas";
import { desc, eq, inArray, sql } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { entity as entityTable, entityMention } from "~/infrastructure/database/schema";
import { excluded } from "~/infrastructure/database/sql";

export interface EntityRecord {
  id: string;
  key: string;
  name: string;
  kind: StoryEntityKind;
  aliases: string;
  wikidata_id: string | null;
  first_seen_at: string;
  last_seen_at: string;
  mention_count: number;
}

export interface EntityMentionRecord {
  id: string;
  name: string;
  kind: StoryEntityKind;
  role: StoryEntityRole;
}

export interface EntityStoryRecord {
  story_id: string;
  role: StoryEntityRole;
}

export interface EntityUpsert {
  id: string;
  key: string;
  name: string;
  kind: StoryEntityKind;
  aliases: readonly string[];
  role: StoryEntityRole;
}

export class EntityRepository extends BaseRepository {
  async get(entityId: string): Promise<EntityRecord | null> {
    return (
      (await this.database.select().from(entityTable).where(eq(entityTable.id, entityId)).get()) ??
      null
    );
  }

  async listByIds(ids: readonly string[]): Promise<EntityRecord[]> {
    return this.selectInChunks(ids, (chunk) =>
      this.database.select().from(entityTable).where(inArray(entityTable.id, chunk)),
    );
  }

  async listNames(): Promise<Pick<EntityRecord, "id" | "name" | "kind">[]> {
    return this.database
      .select({ id: entityTable.id, name: entityTable.name, kind: entityTable.kind })
      .from(entityTable);
  }

  async removeMany(ids: readonly string[]): Promise<void> {
    await this.selectInChunks(ids, async (chunk) => {
      await this.database.delete(entityTable).where(inArray(entityTable.id, chunk));

      return [];
    });
  }

  async setKind(ids: readonly string[], kind: EntityRecord["kind"]): Promise<void> {
    await this.selectInChunks(ids, async (chunk) => {
      await this.database.update(entityTable).set({ kind }).where(inArray(entityTable.id, chunk));

      return [];
    });
  }

  async listForStory(storyId: string): Promise<EntityMentionRecord[]> {
    return this.database
      .select({
        id: entityTable.id,
        name: entityTable.name,
        kind: entityTable.kind,
        role: entityMention.role,
      })
      .from(entityMention)
      .innerJoin(entityTable, eq(entityTable.id, entityMention.entity_id))
      .where(eq(entityMention.story_id, storyId))
      .orderBy(
        sql`CASE ${entityMention.role} WHEN 'subject' THEN 0 WHEN 'quoted' THEN 1 ELSE 2 END`,
        desc(entityTable.mention_count),
      );
  }

  async listStories(entityId: string, limit: number): Promise<EntityStoryRecord[]> {
    return this.database
      .select({ story_id: entityMention.story_id, role: entityMention.role })
      .from(entityMention)
      .where(eq(entityMention.entity_id, entityId))
      .orderBy(desc(entityMention.last_seen_at))
      .limit(limit);
  }

  async recordMentions(
    storyId: string,
    entities: readonly EntityUpsert[],
    seenAt: string,
  ): Promise<void> {
    if (entities.length === 0) {
      return;
    }

    await this.executeStatements(
      entities.flatMap((entity) => [
        this.database
          .insert(entityTable)
          .values({
            id: entity.id,
            key: entity.key,
            name: entity.name,
            kind: entity.kind,
            aliases: JSON.stringify(entity.aliases),
            first_seen_at: seenAt,
            last_seen_at: seenAt,
          })
          .onConflictDoUpdate({
            target: entityTable.id,
            set: {
              aliases: excluded(entityTable.aliases),
              kind: excluded(entityTable.kind),
              last_seen_at: excluded(entityTable.last_seen_at),
            },
          }),
        this.database
          .insert(entityMention)
          .values({
            entity_id: entity.id,
            story_id: storyId,
            role: entity.role,
            first_seen_at: seenAt,
            last_seen_at: seenAt,
          })
          .onConflictDoUpdate({
            target: [entityMention.entity_id, entityMention.story_id],
            set: {
              role: excluded(entityMention.role),
              last_seen_at: excluded(entityMention.last_seen_at),
              mention_count: sql`${entityMention.mention_count} + 1`,
            },
          }),
        this.database
          .update(entityTable)
          .set({
            mention_count: sql`(SELECT COUNT(*) FROM ${entityMention} WHERE ${entityMention.entity_id} = ${entity.id})`,
          })
          .where(eq(entityTable.id, entity.id)),
      ]),
    );
  }
}

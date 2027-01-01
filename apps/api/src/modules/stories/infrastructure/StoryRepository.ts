import {
  and,
  count,
  desc,
  eq,
  getTableColumns,
  gt,
  gte,
  inArray,
  lt,
  ne,
  or,
  sql,
} from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import {
  articleFact,
  quote,
  story as storyTable,
  storyEdge,
  storyVersion,
  entityMention,
  entity,
  coverageDaily,
  termDaily,
} from "~/infrastructure/database/schema";

export interface StoryRecord {
  id: string;
  slug: string;
  title: string;
  status: "open" | "closed";
  opened_at: string;
  last_article_at: string;
  closed_at: string | null;
  article_count: number;
  outlet_count: number;
  primary_topic_key: string | null;
  lead_entity_ids: string;
  version: number;
  versioned_at: string | null;
  versioned_article_count: number;
  versioned_outlet_count: number;
}

export interface StoryVersionRecord {
  story_id: string;
  version: number;
  written_at: string;
  overview: string;
  agreed: string;
  disputed: string;
  gaps: string;
  outlet_angles: string;
  article_ids: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  cost_micros: number;
  body_count: number;
}

export interface NewStory {
  id: string;
  slug: string;
  title: string;
  openedAt: string;
  topicKey: string | null;
}

export interface NewStoryVersion {
  storyId: string;
  version: number;
  writtenAt: string;
  title: string;
  overview: readonly string[];
  agreed: readonly string[];
  disputed: readonly string[];
  gaps: readonly string[];
  outlets: readonly { source: string; angle: string }[];
  articleIds: readonly string[];
  model: string;
  inputTokens: number;
  outputTokens: number;
  costMicros: number;
  bodyCount: number;
  articleCount: number;
  outletCount: number;
}

export class StoryRepository extends BaseRepository {
  async get(storyId: string): Promise<StoryRecord | null> {
    return (
      (await this.database.select().from(storyTable).where(eq(storyTable.id, storyId)).get()) ??
      null
    );
  }

  async listByIds(ids: readonly string[]): Promise<StoryRecord[]> {
    return this.selectInChunks(ids, (chunk) =>
      this.database.select().from(storyTable).where(inArray(storyTable.id, chunk)),
    );
  }

  async setLeadEntities(storyId: string, entityIds: readonly string[]): Promise<void> {
    await this.database
      .update(storyTable)
      .set({ lead_entity_ids: JSON.stringify(entityIds) })
      .where(eq(storyTable.id, storyId));
  }

  async closeQuiet(quietSince: string, closedAt: string): Promise<number> {
    const result = await this.database
      .update(storyTable)
      .set({ status: "closed", closed_at: closedAt })
      .where(and(eq(storyTable.status, "open"), lt(storyTable.last_article_at, quietSince)));

    return result.meta.changes ?? 0;
  }

  async open(story: NewStory): Promise<void> {
    await this.database
      .insert(storyTable)
      .values({
        id: story.id,
        slug: story.slug,
        title: story.title,
        status: "open",
        opened_at: story.openedAt,
        last_article_at: story.openedAt,
        primary_topic_key: story.topicKey,
      })
      .onConflictDoNothing({ target: storyTable.id });
  }

  async recount(storyId: string): Promise<StoryRecord | null> {
    await this.database
      .update(storyTable)
      .set({
        article_count: sql`(SELECT COUNT(*) FROM ${articleFact} WHERE ${articleFact.story_id} = ${storyId})`,
        outlet_count: sql`(SELECT COUNT(DISTINCT ${articleFact.outlet_id}) FROM ${articleFact}
          WHERE ${articleFact.story_id} = ${storyId})`,
        last_article_at: sql`COALESCE((SELECT MAX(${articleFact.published_at}) FROM ${articleFact}
          WHERE ${articleFact.story_id} = ${storyId}), ${storyTable.last_article_at})`,
      })
      .where(eq(storyTable.id, storyId));

    return this.get(storyId);
  }

  async listVersions(storyId: string, limit: number): Promise<StoryVersionRecord[]> {
    return this.database
      .select()
      .from(storyVersion)
      .where(eq(storyVersion.story_id, storyId))
      .orderBy(desc(storyVersion.version))
      .limit(limit);
  }

  async listLatestVersions(storyIds: readonly string[]): Promise<StoryVersionRecord[]> {
    return this.selectInChunks(storyIds, (chunk) =>
      this.database
        .select(getTableColumns(storyVersion))
        .from(storyVersion)
        .innerJoin(
          storyTable,
          and(
            eq(storyTable.id, storyVersion.story_id),
            eq(storyVersion.version, storyTable.version),
          ),
        )
        .where(inArray(storyVersion.story_id, chunk)),
    );
  }

  async listOpenByIds(ids: readonly string[]): Promise<StoryRecord[]> {
    return (await this.listByIds(ids)).filter((story) => story.status === "open");
  }

  async listAwaitingVersion(limit: number): Promise<StoryRecord[]> {
    return this.database
      .select()
      .from(storyTable)
      .where(
        and(
          eq(storyTable.status, "open"),
          or(gte(storyTable.outlet_count, 2), gte(storyTable.article_count, 3)),
          or(
            gt(storyTable.outlet_count, storyTable.versioned_outlet_count),
            gt(storyTable.article_count, storyTable.versioned_article_count),
          ),
        ),
      )
      .orderBy(desc(storyTable.last_article_at))
      .limit(limit);
  }

  async mergeInto(fromStoryId: string, intoStoryId: string, leadEntityIds: readonly string[]) {
    await this.database.batch([
      this.database
        .update(articleFact)
        .set({ story_id: intoStoryId })
        .where(eq(articleFact.story_id, fromStoryId)),
      this.database
        .update(quote)
        .set({ story_id: intoStoryId })
        .where(eq(quote.story_id, fromStoryId)),
      this.database
        .run(sql`INSERT INTO entity_mention (entity_id, story_id, role, first_seen_at, last_seen_at, mention_count)
         SELECT entity_id, ${intoStoryId}, role, first_seen_at, last_seen_at, mention_count
         FROM entity_mention WHERE story_id = ${fromStoryId}
         ON CONFLICT (entity_id, story_id) DO UPDATE SET
           mention_count = entity_mention.mention_count + excluded.mention_count,
           last_seen_at = MAX(entity_mention.last_seen_at, excluded.last_seen_at)`),
      this.database.run(
        sql`UPDATE OR IGNORE story_edge SET from_story_id = ${intoStoryId} WHERE from_story_id = ${fromStoryId}`,
      ),
      this.database.run(
        sql`UPDATE OR IGNORE story_edge SET to_story_id = ${intoStoryId} WHERE to_story_id = ${fromStoryId}`,
      ),
      this.database
        .delete(storyEdge)
        .where(
          or(
            eq(storyEdge.from_story_id, storyEdge.to_story_id),
            eq(storyEdge.from_story_id, fromStoryId),
            eq(storyEdge.to_story_id, fromStoryId),
          ),
        ),
      this.database
        .update(storyTable)
        .set({ lead_entity_ids: JSON.stringify(leadEntityIds) })
        .where(eq(storyTable.id, intoStoryId)),
      this.database.delete(storyTable).where(eq(storyTable.id, fromStoryId)),
    ]);

    return this.recount(intoStoryId);
  }

  async listOpenWithLeads(limit: number): Promise<StoryRecord[]> {
    return this.database
      .select()
      .from(storyTable)
      .where(and(eq(storyTable.status, "open"), ne(storyTable.lead_entity_ids, "[]")))
      .orderBy(desc(storyTable.article_count), storyTable.opened_at)
      .limit(limit);
  }

  async clearGraph(): Promise<void> {
    await this.database.batch([
      this.database.delete(storyEdge),
      this.database.delete(quote),
      this.database.delete(entityMention),
      this.database.delete(entity),
      this.database.delete(storyVersion),
      this.database.delete(articleFact),
      this.database.delete(storyTable),
      this.database.delete(coverageDaily),
      this.database.delete(termDaily),
    ]);
  }

  async countVersionsSince(since: string): Promise<number> {
    const row = await this.database
      .select({ total: count() })
      .from(storyVersion)
      .where(gte(storyVersion.written_at, since))
      .get();

    return row?.total ?? 0;
  }

  async writeVersion(version: NewStoryVersion): Promise<boolean> {
    const insert = this.database
      .run(sql`INSERT INTO story_version (story_id, version, written_at, overview, agreed, disputed, gaps,
         outlet_angles, article_ids, model, input_tokens, output_tokens, cost_micros, body_count)
       SELECT ${version.storyId}, ${version.version}, ${version.writtenAt},
         ${JSON.stringify(version.overview)}, ${JSON.stringify(version.agreed)},
         ${JSON.stringify(version.disputed)}, ${JSON.stringify(version.gaps)},
         ${JSON.stringify(version.outlets)}, ${JSON.stringify(version.articleIds)},
         ${version.model}, ${version.inputTokens}, ${version.outputTokens}, ${version.costMicros},
         ${version.bodyCount}
       WHERE EXISTS (SELECT 1 FROM story WHERE id = ${version.storyId} AND version = ${version.version - 1})`);
    const advance = this.database
      .update(storyTable)
      .set({
        version: version.version,
        title: version.title,
        versioned_at: version.writtenAt,
        versioned_article_count: version.articleCount,
        versioned_outlet_count: version.outletCount,
      })
      .where(and(eq(storyTable.id, version.storyId), eq(storyTable.version, version.version - 1)));
    const [inserted] = await this.database.batch([insert, advance]);

    return (inserted?.meta.changes ?? 0) > 0;
  }
}

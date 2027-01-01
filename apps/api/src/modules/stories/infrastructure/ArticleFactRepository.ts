import { and, desc, eq, gte, inArray, lte } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { articleFact } from "~/infrastructure/database/schema";

export interface ArticleFactRecord {
  id: string;
  url: string;
  outlet_id: string;
  outlet_name: string;
  headline: string;
  standfirst: string;
  published_at: string;
  first_seen_at: string;
  language: string | null;
  topic_key: string | null;
  story_id: string;
  image_url: string | null;
}

export class ArticleFactRepository extends BaseRepository {
  async listByIds(ids: readonly string[]): Promise<ArticleFactRecord[]> {
    return this.selectInChunks(ids, (chunk) =>
      this.database.select().from(articleFact).where(inArray(articleFact.id, chunk)),
    );
  }

  async listByUrls(urls: readonly string[]): Promise<ArticleFactRecord[]> {
    return this.selectInChunks(urls, (chunk) =>
      this.database.select().from(articleFact).where(inArray(articleFact.url, chunk)),
    );
  }

  async listForStory(storyId: string, limit: number): Promise<ArticleFactRecord[]> {
    return this.database
      .select()
      .from(articleFact)
      .where(eq(articleFact.story_id, storyId))
      .orderBy(desc(articleFact.published_at))
      .limit(limit);
  }

  async listTextBetween(
    since: string,
    until: string,
  ): Promise<Pick<ArticleFactRecord, "headline" | "standfirst">[]> {
    return this.database
      .select({ headline: articleFact.headline, standfirst: articleFact.standfirst })
      .from(articleFact)
      .where(and(gte(articleFact.published_at, since), lte(articleFact.published_at, until)));
  }

  async listAllByPublished(): Promise<ArticleFactRecord[]> {
    return this.database
      .select()
      .from(articleFact)
      .orderBy(articleFact.published_at, articleFact.id);
  }

  async hasAny(): Promise<boolean> {
    return (
      (await this.database.select({ id: articleFact.id }).from(articleFact).limit(1).get()) !==
      undefined
    );
  }

  async insert(fact: ArticleFactRecord): Promise<boolean> {
    const result = await this.database
      .insert(articleFact)
      .values({
        id: fact.id,
        url: fact.url,
        outlet_id: fact.outlet_id,
        outlet_name: fact.outlet_name,
        headline: fact.headline,
        standfirst: fact.standfirst,
        published_at: fact.published_at,
        first_seen_at: fact.first_seen_at,
        language: fact.language,
        topic_key: fact.topic_key,
        story_id: fact.story_id,
        image_url: fact.image_url,
      })
      .onConflictDoNothing({ target: articleFact.id });

    return (result.meta.changes ?? 0) > 0;
  }
}

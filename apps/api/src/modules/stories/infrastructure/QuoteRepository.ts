import { desc, eq, getTableColumns, type SQL } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { articleFact, quote } from "~/infrastructure/database/schema";

export interface QuoteRecord {
  id: string;
  story_id: string;
  article_id: string;
  outlet_id: string;
  speaker: string;
  speaker_entity_id: string | null;
  context: string;
  text: string;
  verified_at: string;
  outlet_name: string;
  url: string;
}

export interface QuoteInsert {
  id: string;
  storyId: string;
  articleId: string;
  outletId: string;
  speaker: string;
  speakerEntityId: string | null;
  context: string;
  text: string;
  verifiedAt: string;
}

const quoteColumns = {
  ...getTableColumns(quote),
  outlet_name: articleFact.outlet_name,
  url: articleFact.url,
};

export class QuoteRepository extends BaseRepository {
  async listForStory(storyId: string, limit: number): Promise<QuoteRecord[]> {
    return this.listWhere(eq(quote.story_id, storyId), limit);
  }

  async listForSpeaker(entityId: string, limit: number): Promise<QuoteRecord[]> {
    return this.listWhere(eq(quote.speaker_entity_id, entityId), limit);
  }

  async insertMany(quotes: readonly QuoteInsert[]): Promise<void> {
    await this.executeStatements(
      quotes.map((entry) =>
        this.database
          .insert(quote)
          .values({
            id: entry.id,
            story_id: entry.storyId,
            article_id: entry.articleId,
            outlet_id: entry.outletId,
            speaker: entry.speaker,
            speaker_entity_id: entry.speakerEntityId,
            context: entry.context,
            text: entry.text,
            verified_at: entry.verifiedAt,
          })
          .onConflictDoNothing({ target: quote.id }),
      ),
    );
  }

  private listWhere(condition: SQL, limit: number): Promise<QuoteRecord[]> {
    return this.database
      .select(quoteColumns)
      .from(quote)
      .innerJoin(articleFact, eq(articleFact.id, quote.article_id))
      .where(condition)
      .orderBy(desc(quote.verified_at))
      .limit(limit);
  }
}

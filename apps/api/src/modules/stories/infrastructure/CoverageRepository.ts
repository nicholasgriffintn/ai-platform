import { chunkArray } from "@ngriffin_uk/polychat-utility-core";
import { and, count, desc, eq, gt, gte, inArray, lt, lte, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import {
  articleFact,
  coverageDaily,
  entity,
  entityMention,
  termDaily,
} from "~/infrastructure/database/schema";
import type {
  CoverageFact,
  CoverageMention,
  CoverageRow,
  TermRow,
} from "~/modules/stories/domain/coverage";

const first = alias(articleFact, "first");

const COVERAGE_COLUMNS = 7;
const TERM_COLUMNS = 6;

export interface StoryOutletRow {
  outlet_id: string;
  outlet_name: string;
  article_count: number;
  lead_count: number;
  first_published_at: string;
}

const outletName = sql<string>`MAX(${articleFact.outlet_name})`;
const firstPublishedAt = sql<string>`MIN(${articleFact.published_at})`;

export class CoverageRepository extends BaseRepository {
  async listFactsForDay(day: string): Promise<CoverageFact[]> {
    const rows = await this.database
      .select({
        story_id: articleFact.story_id,
        outlet_id: articleFact.outlet_id,
        outlet_name: articleFact.outlet_name,
        topic_key: articleFact.topic_key,
        is_lead: eq(
          articleFact.id,
          this.database
            .select({ id: first.id })
            .from(first)
            .where(eq(first.story_id, articleFact.story_id))
            .orderBy(first.published_at, first.id)
            .limit(1),
        ),
      })
      .from(articleFact)
      .where(
        and(
          gte(articleFact.published_at, day),
          lt(articleFact.published_at, sql`date(${day}, '+1 day')`),
        ),
      );

    return rows.map((row) => ({
      storyId: row.story_id,
      outletId: row.outlet_id,
      outletName: row.outlet_name,
      topicKey: row.topic_key,
      isLead: row.is_lead === 1,
    }));
  }

  async listMentions(storyIds: readonly string[]): Promise<CoverageMention[]> {
    const rows = await this.selectInChunks(storyIds, (chunk) =>
      this.database
        .select({
          story_id: entityMention.story_id,
          entity_id: entityMention.entity_id,
          name: entity.name,
        })
        .from(entityMention)
        .innerJoin(entity, eq(entity.id, entityMention.entity_id))
        .where(inArray(entityMention.story_id, chunk)),
    );

    return rows.map((row) => ({ storyId: row.story_id, entityId: row.entity_id, name: row.name }));
  }

  async replaceDay(day: string, coverage: readonly CoverageRow[], terms: readonly TermRow[]) {
    const coverageInserts = chunkArray(
      [...coverage],
      BaseRepository.rowsPerInsert(COVERAGE_COLUMNS),
    ).map((rows) =>
      this.database.insert(coverageDaily).values(
        rows.map((row) => ({
          day: row.day,
          subject_kind: row.subjectKind,
          subject_key: row.subjectKey,
          outlet_id: row.outletId,
          outlet_name: row.outletName,
          article_count: row.articleCount,
          lead_count: row.leadCount,
        })),
      ),
    );
    const termInserts = chunkArray([...terms], BaseRepository.rowsPerInsert(TERM_COLUMNS)).map(
      (rows) =>
        this.database.insert(termDaily).values(
          rows.map((row) => ({
            day: row.day,
            term_kind: row.termKind,
            term_key: row.termKey,
            term: row.term,
            article_count: row.articleCount,
            story_count: row.storyCount,
          })),
        ),
    );

    await this.executeStatements([
      this.database.delete(coverageDaily).where(eq(coverageDaily.day, day)),
      this.database.delete(termDaily).where(eq(termDaily.day, day)),
      ...coverageInserts,
      ...termInserts,
    ]);
  }

  async listDayRange(): Promise<{ first: string | null; last: string | null }> {
    const row = await this.database
      .select({
        first: sql<string | null>`MIN(${coverageDaily.day})`,
        last: sql<string | null>`MAX(${coverageDaily.day})`,
      })
      .from(coverageDaily)
      .where(gt(coverageDaily.article_count, 0))
      .get();

    return { first: row?.first ?? null, last: row?.last ?? null };
  }

  async listCoverageRows(since: string, until: string): Promise<CoverageRow[]> {
    const rows = await this.database
      .select()
      .from(coverageDaily)
      .where(and(gte(coverageDaily.day, since), lte(coverageDaily.day, until)));

    return rows.map((row) => ({
      day: row.day,
      subjectKind: row.subject_kind,
      subjectKey: row.subject_key,
      outletId: row.outlet_id,
      outletName: row.outlet_name,
      articleCount: row.article_count,
      leadCount: row.lead_count,
    }));
  }

  async listTermRows(since: string, until: string): Promise<TermRow[]> {
    const rows = await this.database
      .select()
      .from(termDaily)
      .where(and(gte(termDaily.day, since), lte(termDaily.day, until)));

    return rows.map((row) => ({
      day: row.day,
      termKind: row.term_kind,
      termKey: row.term_key,
      term: row.term,
      articleCount: row.article_count,
      storyCount: row.story_count,
    }));
  }

  async firstFactDay(): Promise<string | null> {
    const row = await this.database
      .select({ day: sql<string | null>`substr(MIN(${articleFact.published_at}), 1, 10)` })
      .from(articleFact)
      .get();

    return row?.day ?? null;
  }

  async listStoryOutlets(storyId: string): Promise<StoryOutletRow[]> {
    const leadArticleId = this.database
      .select({ id: first.id })
      .from(first)
      .where(eq(first.story_id, articleFact.story_id))
      .orderBy(first.published_at, first.id)
      .limit(1);

    return this.database
      .select({
        outlet_id: articleFact.outlet_id,
        outlet_name: outletName,
        article_count: count(),
        lead_count: sql<
          StoryOutletRow["lead_count"]
        >`SUM(CASE WHEN ${articleFact.id} = ${leadArticleId} THEN 1 ELSE 0 END)`,
        first_published_at: firstPublishedAt,
      })
      .from(articleFact)
      .where(eq(articleFact.story_id, storyId))
      .groupBy(articleFact.outlet_id)
      .orderBy(firstPublishedAt);
  }

  async listEntityOutlets(entityId: string, limit: number): Promise<StoryOutletRow[]> {
    return this.database
      .select({
        outlet_id: articleFact.outlet_id,
        outlet_name: outletName,
        article_count: count(),
        lead_count: sql<number>`0`,
        first_published_at: firstPublishedAt,
      })
      .from(entityMention)
      .innerJoin(articleFact, eq(articleFact.story_id, entityMention.story_id))
      .where(eq(entityMention.entity_id, entityId))
      .groupBy(articleFact.outlet_id)
      .orderBy(desc(count()), outletName)
      .limit(limit);
  }
}

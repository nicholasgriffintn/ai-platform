import { chunkArray } from "@ngriffin_uk/polychat-utility-core";
import { parseJsonRecord, parseJsonStringArray } from "@ngriffin_uk/polychat-utility-server/json";
import { asc, eq } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { artificialAnalysisModels } from "~/infrastructure/database/schema";
import { excluded } from "~/infrastructure/database/sql";
import type {
  ArtificialAnalysisModelRecord,
  ArtificialAnalysisScoreResult,
} from "~/modules/model-analysis/application/artificial-analysis/types";

function parseModelRow(
  row: typeof artificialAnalysisModels.$inferSelect,
): ArtificialAnalysisModelRecord {
  return {
    ...row,
    evaluations: parseJsonRecord(row.evaluations),
    pricing: parseJsonRecord(row.pricing),
    derived_strengths: parseJsonStringArray(row.derived_strengths),
    derived_scores: parseJsonRecord(row.derived_scores),
  };
}

const UPSERT_BATCH_SIZE = 50;

function toInsertValues(record: ArtificialAnalysisModelRecord) {
  return {
    id: record.id,
    name: record.name,
    slug: record.slug ?? null,
    creator_id: record.creator_id ?? null,
    creator_name: record.creator_name ?? null,
    creator_slug: record.creator_slug ?? null,
    evaluations: JSON.stringify(record.evaluations),
    pricing: JSON.stringify(record.pricing),
    intelligence_index: record.intelligence_index ?? null,
    coding_index: record.coding_index ?? null,
    agentic_index: record.agentic_index ?? null,
    intelligence_index_version: record.intelligence_index_version ?? null,
    price_1m_blended_3_to_1: record.price_1m_blended_3_to_1 ?? null,
    price_1m_input_tokens: record.price_1m_input_tokens ?? null,
    price_1m_output_tokens: record.price_1m_output_tokens ?? null,
    median_output_tokens_per_second: record.median_output_tokens_per_second ?? null,
    median_time_to_first_token_seconds: record.median_time_to_first_token_seconds ?? null,
    median_time_to_first_answer_token_seconds:
      record.median_time_to_first_answer_token_seconds ?? null,
    median_end_to_end_response_time_seconds: record.median_end_to_end_response_time_seconds ?? null,
    source: record.source,
    source_url: record.source_url,
    ingested_at: record.ingested_at,
  };
}

const replacedColumns = {
  name: excluded(artificialAnalysisModels.name),
  slug: excluded(artificialAnalysisModels.slug),
  creator_id: excluded(artificialAnalysisModels.creator_id),
  creator_name: excluded(artificialAnalysisModels.creator_name),
  creator_slug: excluded(artificialAnalysisModels.creator_slug),
  evaluations: excluded(artificialAnalysisModels.evaluations),
  pricing: excluded(artificialAnalysisModels.pricing),
  intelligence_index: excluded(artificialAnalysisModels.intelligence_index),
  coding_index: excluded(artificialAnalysisModels.coding_index),
  agentic_index: excluded(artificialAnalysisModels.agentic_index),
  intelligence_index_version: excluded(artificialAnalysisModels.intelligence_index_version),
  price_1m_blended_3_to_1: excluded(artificialAnalysisModels.price_1m_blended_3_to_1),
  price_1m_input_tokens: excluded(artificialAnalysisModels.price_1m_input_tokens),
  price_1m_output_tokens: excluded(artificialAnalysisModels.price_1m_output_tokens),
  median_output_tokens_per_second: excluded(
    artificialAnalysisModels.median_output_tokens_per_second,
  ),
  median_time_to_first_token_seconds: excluded(
    artificialAnalysisModels.median_time_to_first_token_seconds,
  ),
  median_time_to_first_answer_token_seconds: excluded(
    artificialAnalysisModels.median_time_to_first_answer_token_seconds,
  ),
  median_end_to_end_response_time_seconds: excluded(
    artificialAnalysisModels.median_end_to_end_response_time_seconds,
  ),
  source: excluded(artificialAnalysisModels.source),
  source_url: excluded(artificialAnalysisModels.source_url),
  ingested_at: excluded(artificialAnalysisModels.ingested_at),
  derived_strengths: null,
  derived_scores: null,
};

export class ArtificialAnalysisRepository extends BaseRepository {
  public async upsertMany(records: ArtificialAnalysisModelRecord[]): Promise<number> {
    for (const chunk of chunkArray(records, UPSERT_BATCH_SIZE)) {
      await this.executeStatements(
        chunk.map((record) =>
          this.database
            .insert(artificialAnalysisModels)
            .values(toInsertValues(record))
            .onConflictDoUpdate({ target: artificialAnalysisModels.id, set: replacedColumns }),
        ),
      );
    }

    return records.length;
  }

  public async listAll(): Promise<ArtificialAnalysisModelRecord[]> {
    const rows = await this.database
      .select()
      .from(artificialAnalysisModels)
      .orderBy(asc(artificialAnalysisModels.name));

    return rows.map(parseModelRow);
  }

  public async updateDerivedScores(
    modelId: string,
    result: ArtificialAnalysisScoreResult,
  ): Promise<void> {
    await this.database
      .update(artificialAnalysisModels)
      .set({
        derived_strengths: JSON.stringify(result.strengths),
        derived_scores: JSON.stringify(result.scores),
      })
      .where(eq(artificialAnalysisModels.id, modelId));
  }
}

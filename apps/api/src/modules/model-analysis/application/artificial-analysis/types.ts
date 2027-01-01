export type ArtificialAnalysisScores = {
  intelligence?: number;
  coding?: number;
  agentic?: number;
  price?: number;
  outputSpeed?: number;
  firstTokenLatency?: number;
  arenaQuality?: number;
  audioQuality?: number;
  transcriptionQuality?: number;
};

export type ArtificialAnalysisScoreResult = {
  strengths: string[];
  scores: ArtificialAnalysisScores;
};

export type ArtificialAnalysisModelRecord = {
  id: string;
  name: string;
  slug?: string | null;
  creator_id?: string | null;
  creator_name?: string | null;
  creator_slug?: string | null;
  evaluations: Record<string, unknown>;
  pricing: Record<string, unknown>;
  intelligence_index?: number | null;
  coding_index?: number | null;
  agentic_index?: number | null;
  intelligence_index_version?: number | null;
  price_1m_blended_3_to_1?: number | null;
  price_1m_input_tokens?: number | null;
  price_1m_output_tokens?: number | null;
  median_output_tokens_per_second?: number | null;
  median_time_to_first_token_seconds?: number | null;
  median_time_to_first_answer_token_seconds?: number | null;
  median_end_to_end_response_time_seconds?: number | null;
  derived_strengths?: string[];
  derived_scores?: ArtificialAnalysisScores;
  source: "artificial_analysis";
  source_url: "https://artificialanalysis.ai/";
  ingested_at: string;
  created_at?: string | null;
  updated_at?: string | null;
};

export type ArtificialAnalysisScoringInput = {
  evaluations?: Record<string, unknown> | null;
  pricing?: Record<string, unknown> | null;
  median_output_tokens_per_second?: number | null;
  median_time_to_first_token_seconds?: number | null;
};

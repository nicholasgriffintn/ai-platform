import type { RerankingRequest } from "@ngriffin_uk/polychat-schemas";
import { isRecord } from "@ngriffin_uk/polychat-utility-core";

import { resolveHostProviderApiKey } from "../../../credentials.js";
import { fetchAIResponse } from "../../../fetch.js";
import { directTarget } from "../../../transport.js";
import { BaseRerankingProvider, readUsageCount, type Ranking } from "../base.js";

export const COHERE_RERANKING_PROVIDER_NAME = "cohere";
export const COHERE_API_BASE_URL = "https://api.cohere.com";

export class CohereRerankingProvider extends BaseRerankingProvider {
  readonly name = COHERE_RERANKING_PROVIDER_NAME;
  protected readonly vendor = "Cohere";

  protected async requestRanking(model: string, request: RerankingRequest): Promise<unknown> {
    const apiKey = await resolveHostProviderApiKey(this.runtime.host, {
      env: this.env,
      providerName: this.name,
      envKeyName: "COHERE_API_KEY",
      userId: this.user?.id,
    });

    return fetchAIResponse(
      this.name,
      directTarget(`${COHERE_API_BASE_URL}/v2/rerank`, {
        Accept: "application/json",
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      }),
      {
        model,
        query: request.query,
        documents: request.documents.map((document) => document.text),
        top_n: request.topK,
      },
      {
        maxAttempts: 1,
        responseType: "json",
        maxResponseBytes: 1_024 * 1_024,
        includeErrorBodyInLogs: false,
      },
    );
  }

  protected readRanking(raw: unknown): Ranking {
    const response = isRecord(raw) ? raw : {};
    const searchUnits = isRecord(response.meta)
      ? readUsageCount(response.meta.billed_units, "search_units")
      : undefined;

    return {
      results: this.readResults(response.results, { index: "index", score: "relevance_score" }),
      usage: searchUnits === undefined ? undefined : { search_units: searchUnits },
    };
  }
}

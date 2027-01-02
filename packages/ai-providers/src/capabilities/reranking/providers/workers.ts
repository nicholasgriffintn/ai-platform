import type { RerankingRequest } from "@ngriffin_uk/polychat-schemas";
import { isRecord } from "@ngriffin_uk/polychat-utility-core";

import { BaseRerankingProvider, type Ranking } from "../base.js";

export const WORKERS_AI_RERANKING_PROVIDER_NAME = "workers-ai";

export class WorkersAiRerankingProvider extends BaseRerankingProvider {
  readonly name = WORKERS_AI_RERANKING_PROVIDER_NAME;
  protected readonly vendor = "Workers AI";

  protected requestRanking(model: string, request: RerankingRequest): Promise<unknown> {
    return this.runtime.providers.resolve("inference", this.name, { env: this.env }).run({
      env: this.env,
      user: this.user,
      model,
      input: {
        query: request.query,
        contexts: request.documents.map(({ text }) => ({ text })),
        ...(request.topK === undefined ? {} : { top_k: request.topK }),
      },
      gateway: { skipCache: true },
    });
  }

  protected readRanking(raw: unknown): Ranking {
    return {
      results: this.readResults(isRecord(raw) ? raw.response : undefined, {
        index: "id",
        score: "score",
      }),
    };
  }
}

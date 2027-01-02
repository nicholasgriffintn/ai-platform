import type { RerankingRequest } from "@ngriffin_uk/polychat-schemas";
import { isRecord } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { greenPtJsonRequest, resolveGreenPtApiKey } from "../../../utils/greenpt.js";
import { BaseRerankingProvider, readUsageCount, type Ranking } from "../base.js";

export const GREENPT_RERANKING_PROVIDER_NAME = "greenpt";
const GREENPT_RERANKING_MODEL = "green-rerank";

export class GreenPtRerankingProvider extends BaseRerankingProvider {
  readonly name = GREENPT_RERANKING_PROVIDER_NAME;
  protected readonly vendor = "GreenPT";

  protected validateModel(model: string): void {
    if (model !== GREENPT_RERANKING_MODEL) {
      throw new AssistantError(
        `Model ${model} is not supported by the GreenPT reranking provider`,
        ErrorType.PARAMS_ERROR,
        400,
      );
    }
  }

  protected async requestRanking(model: string, request: RerankingRequest): Promise<unknown> {
    return greenPtJsonRequest({
      apiKey: await resolveGreenPtApiKey(this.runtime.host, {
        env: this.env,
        userId: this.user?.id,
      }),
      path: "/rerank",
      label: "GreenPT reranking",
      payload: {
        model,
        query: request.query,
        documents: request.documents.map((document) => document.text),
        top_n: request.topK,
        return_documents: false,
      },
    });
  }

  protected readRanking(raw: unknown): Ranking {
    const response = isRecord(raw) ? raw : {};
    const inputTokens = readUsageCount(response.usage, "total_tokens");

    return {
      results: this.readResults(response.results, { index: "index", score: "relevance_score" }),
      usage: inputTokens === undefined ? undefined : { input_tokens: inputTokens },
    };
  }
}

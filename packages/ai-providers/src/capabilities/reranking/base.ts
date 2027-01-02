import type {
  RerankingRequest,
  RerankingResponse,
  RerankingUsage,
} from "@ngriffin_uk/polychat-schemas";
import { isRecord } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { ProviderEnv, ProviderUser } from "../../env.js";
import { trackCapabilityRequest } from "../../metrics.js";
import type { ProviderRuntime } from "../../runtime.js";
import type { RerankingProvider } from "../../types/reranking.js";
import { withConcealedProviderError } from "../../utils/errors.js";
import { requireRequestModel } from "../../utils/required-model.js";
import {
  normaliseIndexedRerankingResponse,
  validateRerankingRequest,
  type IndexedRerankingResult,
} from "./normalise.js";

export interface Ranking {
  results: IndexedRerankingResult[];
  usage?: RerankingUsage;
}

export abstract class BaseRerankingProvider implements RerankingProvider {
  abstract readonly name: string;
  protected abstract readonly vendor: string;

  constructor(
    protected readonly env: ProviderEnv,
    protected readonly user: ProviderUser | undefined,
    protected readonly runtime: ProviderRuntime,
  ) {}

  protected abstract requestRanking(model: string, request: RerankingRequest): Promise<unknown>;

  protected abstract readRanking(raw: unknown): Ranking;

  protected validateModel(_model: string): void {}

  async rerank(unvalidatedRequest: RerankingRequest): Promise<RerankingResponse> {
    const request = validateRerankingRequest(unvalidatedRequest);
    const model = requireRequestModel(request.model, "reranking");

    this.validateModel(model);

    return trackCapabilityRequest(this.runtime.host, {
      provider: this.name,
      model,
      env: this.env,
      user: this.user,
      request,
      settings: { documentCount: request.documents.length, topK: request.topK },
      operation: async () => {
        const raw = await withConcealedProviderError(`${this.vendor} reranking failed`, () =>
          this.requestRanking(model, request),
        );

        return normaliseIndexedRerankingResponse({
          provider: this.name,
          model,
          request,
          ...this.readRanking(raw),
        });
      },
    });
  }

  protected readResults(
    results: unknown,
    fields: { index: string; score: string },
  ): IndexedRerankingResult[] {
    if (!Array.isArray(results) || !results.every(isRecord)) {
      throw new AssistantError(
        `${this.vendor} returned an unexpected reranking payload`,
        ErrorType.PROVIDER_ERROR,
        502,
      );
    }

    return results.map((result) => ({ index: result[fields.index], score: result[fields.score] }));
  }
}

export function readUsageCount(source: unknown, field: string): number | undefined {
  const count = isRecord(source) ? source[field] : undefined;

  return typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : undefined;
}

import type { ExtractionResponse } from "@ngriffin_uk/polychat-schemas";

import type { ProviderEnv, ProviderUser } from "../../../env.js";
import { trackCapabilityRequest } from "../../../metrics.js";
import type { ProviderRuntime } from "../../../runtime.js";
import type { ExtractionProvider, ExtractionRequest } from "../../../types/extraction.js";
import { withConcealedProviderError } from "../../../utils/errors.js";
import { normaliseExtractionResponse } from "../../../utils/extractions.js";
import {
  resolveWorkersExtractionModel,
  validateWorkersExtractionRequest,
} from "../../../utils/workers-extractions.js";

export const WORKERS_AI_EXTRACTION_PROVIDER_NAME = "workers-ai";

export class WorkersAiExtractionProvider implements ExtractionProvider {
  readonly name = WORKERS_AI_EXTRACTION_PROVIDER_NAME;

  constructor(
    private readonly env: ProviderEnv,
    private readonly user: ProviderUser | undefined,
    private readonly runtime: ProviderRuntime,
  ) {}

  async extract(request: ExtractionRequest): Promise<ExtractionResponse> {
    const { model, selector } = resolveWorkersExtractionModel(request.model);

    validateWorkersExtractionRequest(request);

    return trackCapabilityRequest(this.runtime.host, {
      provider: this.name,
      model,
      env: this.env,
      user: this.user,
      request,
      settings: { fieldCount: Object.keys(request.fields).length },
      operation: async () => {
        const raw = await withConcealedProviderError("Workers AI extraction failed", () =>
          this.runtime.providers.resolve("inference", this.name, { env: this.env }).run({
            env: this.env,
            user: this.user,
            model,
            input: {
              model: selector,
              state: request.state ?? "",
              fields: request.fields,
              ...(request.images?.length ? { images: request.images } : {}),
              ...(request.reference_date ? { reference_date: request.reference_date } : {}),
              ...(request.options ? { options: request.options } : {}),
            },
            gateway: { skipCache: true },
          }),
        );

        return { ...normaliseExtractionResponse(raw, this.name, model, request.fields), model };
      },
    });
  }
}

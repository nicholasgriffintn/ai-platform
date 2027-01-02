import {
  pickDecisionMedia,
  type DecisionAssets,
  type DecisionResponse,
} from "@ngriffin_uk/polychat-schemas";

import type { ProviderEnv, ProviderUser } from "../../../env.js";
import { trackCapabilityRequest } from "../../../metrics.js";
import type { ProviderRuntime } from "../../../runtime.js";
import type { DecisionProvider, DecisionRequest } from "../../../types/decision.js";
import { normaliseDecisionResponse } from "../../../utils/decisions.js";
import { withConcealedProviderError } from "../../../utils/errors.js";
import {
  resolveWorkersDecisionModel,
  validateWorkersDecisionRequest,
} from "../../../utils/workers-decisions.js";

export const WORKERS_AI_DECISION_PROVIDER_NAME = "workers-ai";

function decisionAssetsAsDataUrls(assets: DecisionAssets | undefined): string[] {
  return Object.values(assets ?? {}).map(
    (asset) => `data:image/${asset.format === "png" ? "png" : "jpeg"};base64,${asset.data_base64}`,
  );
}

export class WorkersAiDecisionProvider implements DecisionProvider {
  readonly name = WORKERS_AI_DECISION_PROVIDER_NAME;

  constructor(
    private readonly env: ProviderEnv,
    private readonly user: ProviderUser | undefined,
    private readonly runtime: ProviderRuntime,
  ) {}

  async decide(request: DecisionRequest): Promise<DecisionResponse> {
    const target = resolveWorkersDecisionModel(request.model);

    validateWorkersDecisionRequest(request, target);
    const { model, selector } = target;

    return trackCapabilityRequest(this.runtime.host, {
      provider: this.name,
      model,
      env: this.env,
      user: this.user,
      request,
      settings: { questionCount: Object.keys(request.questions).length },
      operation: async () => {
        const media = pickDecisionMedia(request);
        const assetImages = decisionAssetsAsDataUrls(request.assets);
        const raw = await withConcealedProviderError("Workers AI decisions failed", () =>
          this.runtime.providers.resolve("inference", this.name, { env: this.env }).run({
            env: this.env,
            user: this.user,
            model,
            input: {
              model: selector,
              state: request.state,
              questions: request.questions,
              ...media,
              ...(assetImages.length > 0
                ? { images: [...(media.images ?? []), ...assetImages] }
                : {}),
            },
            gateway: { skipCache: true },
          }),
        );

        return { ...normaliseDecisionResponse(raw, this.name, model), model };
      },
    });
  }
}

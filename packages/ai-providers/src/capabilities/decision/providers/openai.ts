import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import type { DecisionResponse } from "@ngriffin_uk/polychat-schemas";

import { resolveHostProviderApiKey } from "../../../credentials.js";
import type { ProviderEnv, ProviderUser } from "../../../env.js";
import { fetchAIResponse } from "../../../fetch.js";
import { trackProviderMetrics } from "../../../metrics.js";
import type { ProviderRuntime } from "../../../runtime.js";
import { directTarget } from "../../../transport.js";
import type { DecisionProvider, DecisionRequest } from "../../../types/decision.js";
import {
  assertNoBoxQuestions,
  assertNoLongContext,
  assertTextOnlyDecisionRequest,
} from "../../../utils/decisions.js";
import {
  buildOpenAIDecisionRequest,
  normaliseOpenAIDecisionResponse,
} from "../../../utils/openai-decisions.js";
import { requireRequestModel } from "../../../utils/required-model.js";

const logger = getLogger({ prefix: "lib/decision/openai" });

export const OPENAI_DECISION_PROVIDER_NAME = "openai";

export class OpenAIDecisionProvider implements DecisionProvider {
  readonly name = OPENAI_DECISION_PROVIDER_NAME;

  constructor(
    private readonly env: ProviderEnv,
    private readonly user: ProviderUser | undefined,
    private readonly runtime: ProviderRuntime,
  ) {}

  async decide(request: DecisionRequest): Promise<DecisionResponse> {
    assertTextOnlyDecisionRequest(request, "OpenAI");
    assertNoBoxQuestions(request.questions, "OpenAI");
    assertNoLongContext(request, "OpenAI");
    const model = requireRequestModel(request.model, "decision");
    const body = buildOpenAIDecisionRequest(request, model);
    const apiKey = await resolveHostProviderApiKey(this.runtime.host, {
      env: this.env,
      providerName: this.name,
      envKeyName: "OPENAI_API_KEY",
      userId: this.user?.id,
      logger,
    });

    return trackProviderMetrics(this.runtime.host, {
      provider: this.name,
      model,
      env: this.env,
      userId: this.user?.id,
      completion_id: request.completion_id,
      request: {
        env: this.env,
        completion_id: request.completion_id,
        conversationId: request.conversationId,
      },
      settings: { questionCount: body.questions.length },
      operation: async () => {
        const raw = await fetchAIResponse<unknown>(
          this.name,
          directTarget("https://api.openai.com/v1/decisions", {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          }),
          body,
          { includeErrorBodyInLogs: false, maxResponseBytes: 1_048_576 },
        );

        return normaliseOpenAIDecisionResponse(raw, request.questions);
      },
    });
  }
}

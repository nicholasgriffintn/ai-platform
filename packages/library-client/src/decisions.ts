import type { DecisionRequest, DecisionResponse } from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "./openapi-client.js";

const MEDIA_DECISION_TIMEOUT_MS = 60_000;

export const decisionsService = {
  decide(request: DecisionRequest): Promise<DecisionResponse> {
    return requestApi("post", "/decisions", {
      body: request,
      timeoutMs: MEDIA_DECISION_TIMEOUT_MS,
    });
  },
};

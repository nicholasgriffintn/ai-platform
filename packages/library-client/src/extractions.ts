import type { ExtractionRequest, ExtractionResponse } from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "./openapi-client.js";

const IMAGE_EXTRACTION_TIMEOUT_MS = 60_000;

export const extractionsService = {
  extract(request: ExtractionRequest): Promise<ExtractionResponse> {
    return requestApi("post", "/extractions", {
      body: request,
      timeoutMs: IMAGE_EXTRACTION_TIMEOUT_MS,
    });
  },
};

import type { StreamFn } from "@earendil-works/pi-agent-core";
import type { Model, SimpleStreamOptions } from "@earendil-works/pi-ai";
import { streamSimple } from "@earendil-works/pi-ai/api/openai-completions";
import type { SandboxModelSettings } from "@ngriffin_uk/polychat-schemas";
import { isRecord } from "@ngriffin_uk/polychat-utility-core";

import { createPolychatRequest } from "../polychat-request";

const MODEL_BASE_URL = "http://polychat-api";
const MODEL_REQUEST_RETRIES = 3;
const DEFAULT_CONTEXT_WINDOW = 128_000;
const DEFAULT_MAX_OUTPUT_TOKENS = 16_384;
const RETRYABLE_STATUS_CODES = new Set([408, 409, 425, 429, 500, 502, 503, 504]);

export class ModelRequestError extends Error {
  constructor(
    message: string,
    public readonly retryable: boolean,
  ) {
    super(message);
    this.name = "ModelRequestError";
  }
}

export interface PolychatModel {
  model: Model<"openai-completions">;
  stream: StreamFn;
  toError(message: string | undefined): ModelRequestError;
}

export function createPolychatModel(params: {
  modelId: string;
  contextWindow?: number;
  settings?: SandboxModelSettings;
  userToken: string;
  api: Pick<Fetcher, "fetch">;
}): PolychatModel {
  const { max_tokens: maxTokens, ...settings } = params.settings ?? {};
  const model: Model<"openai-completions"> = {
    id: params.modelId,
    name: params.modelId,
    api: "openai-completions",
    provider: "polychat",
    baseUrl: MODEL_BASE_URL,
    input: ["text"],
    reasoning: true,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: params.contextWindow ?? DEFAULT_CONTEXT_WINDOW,
    maxTokens: maxTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
  };
  let lastStatus: number | undefined;

  const fetchModel: NonNullable<SimpleStreamOptions["fetch"]> = async (input, init) => {
    const { pathname, search } = new URL(input instanceof Request ? input.url : input);
    const response = await params.api.fetch(
      createPolychatRequest(`${pathname}${search}`, init ?? {}),
    );

    lastStatus = response.status;

    return response;
  };

  return {
    model,
    stream: (_model, context, options) =>
      streamSimple(model, context, {
        ...options,
        apiKey: params.userToken,
        fetch: fetchModel,
        identity: { attribution: null, client: "polychat-sandbox" },
        maxRetries: MODEL_REQUEST_RETRIES,
        maxTokens: model.maxTokens,
        onPayload: (payload) => (isRecord(payload) ? { ...payload, ...settings } : payload),
      }),
    toError: (message) =>
      new ModelRequestError(
        message ?? "The model request failed",
        lastStatus === undefined || lastStatus < 400 || RETRYABLE_STATUS_CODES.has(lastStatus),
      ),
  };
}

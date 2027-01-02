import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { getErrorMessage } from "@ngriffin_uk/polychat-utility-server/errors";

import { getLogger } from "./logger.js";
import { createWorkerTelemetry } from "./telemetry.js";
import type { Telemetry } from "./telemetry.js";
import type { AiErrorInfo, TelemetryEnv, TelemetryIdentity } from "./types.js";

const logger = getLogger({ prefix: "ai-telemetry/embedding" });

const EMBED_DOCUMENT_SPAN_NAME = "embed_document";
const EMBED_QUERY_SPAN_NAME = "embed_query";

export interface EmbedderLike {
  embedDocument(content: string): Promise<number[]>;
  embedQuery(content: string): Promise<number[]>;
}

export type EmbeddingTelemetryOptions = {
  env?: TelemetryEnv;
  telemetry?: Telemetry;
  identity?: TelemetryIdentity;
  provider: string;
  model: string;
  estimateInputTokens?: (input: string) => number;
};

type EmbeddingOutcome = {
  traceId: string;
  spanId: string;
  spanName: string;
  input: string;
  latencyMs: number;
  error?: AiErrorInfo;
};

export function withEmbeddingTelemetry(
  embedder: EmbedderLike,
  options: EmbeddingTelemetryOptions,
): EmbedderLike {
  const telemetry = options.telemetry ?? createWorkerTelemetry({ env: options.env ?? {} });

  const emit = (outcome: EmbeddingOutcome): void => {
    try {
      telemetry.captureAiEmbedding({
        ...options.identity,
        ...outcome,
        inputTokens: options.estimateInputTokens?.(outcome.input),
        provider: options.provider,
        model: options.model,
      });
    } catch (error) {
      logger.warn("Failed to capture embedding telemetry", {
        error: getErrorMessage(error),
      });
    }
  };

  const track = async <R>(
    spanName: string,
    input: string,
    operation: () => Promise<R>,
  ): Promise<R> => {
    const traceId = generateId();
    const spanId = generateId();
    const startedAt = performance.now();

    try {
      const result = await operation();

      emit({ traceId, spanId, spanName, input, latencyMs: performance.now() - startedAt });

      return result;
    } catch (error) {
      emit({
        traceId,
        spanId,
        spanName,
        input,
        latencyMs: performance.now() - startedAt,
        error: { message: getErrorMessage(error) },
      });

      throw error;
    }
  };

  return {
    embedDocument: (content) =>
      track(EMBED_DOCUMENT_SPAN_NAME, content, () => embedder.embedDocument(content)),
    embedQuery: (content) =>
      track(EMBED_QUERY_SPAN_NAME, content, () => embedder.embedQuery(content)),
  };
}

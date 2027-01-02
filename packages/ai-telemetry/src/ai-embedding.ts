import { buildAiEmbeddingProperties } from "./ai-embedding-properties.js";
import { AI_EMBEDDING_EVENT_NAME, AI_OBSERVABILITY_EVENT_CATEGORY } from "./constants.js";
import type {
  ResolvedAiEmbedding,
  TelemetryEvent,
  TelemetryIdentity,
  TelemetryPersonProperties,
} from "./types.js";

export type AiEmbeddingEventInput = Omit<ResolvedAiEmbedding, keyof TelemetryIdentity> & {
  distinctId: string;
  personProperties?: TelemetryPersonProperties;
};

export function buildAiEmbeddingEvent(input: AiEmbeddingEventInput): TelemetryEvent {
  return {
    name: AI_EMBEDDING_EVENT_NAME,
    category: AI_OBSERVABILITY_EVENT_CATEGORY,
    distinctId: input.distinctId,
    personProperties: input.personProperties,
    properties: buildAiEmbeddingProperties(input),
  };
}

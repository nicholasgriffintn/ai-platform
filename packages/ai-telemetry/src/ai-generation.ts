import { buildAiGenerationProperties } from "./ai-generation-properties.js";
import { AI_GENERATION_EVENT_NAME, AI_OBSERVABILITY_EVENT_CATEGORY } from "./constants.js";
import type {
  ResolvedAiGeneration,
  TelemetryEvent,
  TelemetryIdentity,
  TelemetryPersonProperties,
} from "./types.js";

export type AiGenerationEventInput = Omit<ResolvedAiGeneration, keyof TelemetryIdentity> & {
  distinctId: string;
  personProperties?: TelemetryPersonProperties;
};

export function buildAiGenerationEvent(input: AiGenerationEventInput): TelemetryEvent {
  return {
    name: AI_GENERATION_EVENT_NAME,
    category: AI_OBSERVABILITY_EVENT_CATEGORY,
    distinctId: input.distinctId,
    personProperties: input.personProperties,
    properties: buildAiGenerationProperties(input),
  };
}

import type {
  CreateRealtimeSessionOptions,
  RealtimeSession,
} from "@ngriffin_uk/polychat-library-realtime";
import type { RealtimeLiveProviderCatalogueResponse } from "@ngriffin_uk/polychat-schemas";

import { listApiItems, requestApi } from "./openapi-client.js";

export async function fetchRealtimeLiveProviders(): Promise<RealtimeLiveProviderCatalogueResponse> {
  return {
    providers: await listApiItems("/realtime/providers"),
  };
}

export function createRealtimeSession(
  options: CreateRealtimeSessionOptions,
): Promise<RealtimeSession> {
  return requestApi("post", "/realtime/sessions", {
    query: {
      type: options.type,
      provider: options.provider,
      model: options.model,
      transport: options.transport,
      language: options.language,
      target_language: options.targetLanguage,
      voice: options.voice,
      instructions: options.instructions,
      delay: options.delay,
      speakers: options.speakerLabels ? "true" : undefined,
      input_modalities: options.inputModalities?.join(","),
      output_modalities: options.outputModalities?.join(","),
    },
    signal: options.signal,
    timeoutMs: options.timeoutMs,
  });
}

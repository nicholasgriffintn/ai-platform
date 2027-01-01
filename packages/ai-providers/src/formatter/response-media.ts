import type { ModelModalities } from "@ngriffin_uk/polychat-schemas";

import type { GeneratedMediaContext } from "../generated-media.js";
import type { ResponseFormatOptions } from "./adapter.js";

export function getModalityState(modalities?: ModelModalities) {
  const inputs = modalities?.input ?? ["text"];
  const outputs = modalities?.output ?? inputs;
  const inputSet = new Set(inputs);
  const outputSet = new Set(outputs);

  return {
    inputSet,
    outputSet,
    producesImages: outputSet.has("image"),
    producesVideo: outputSet.has("video"),
    producesAudio: outputSet.has("audio"),
    producesText: outputSet.has("text"),
  };
}

export function getGeneratedMediaContext(options: ResponseFormatOptions): GeneratedMediaContext {
  return {
    storage: options.storage,
    model: options.model,
    modalities: options.modalities,
    completionId: options.completion_id,
    userId: options.userId,
  };
}

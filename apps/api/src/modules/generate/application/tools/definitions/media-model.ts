import { getModelIdsByOutput, getProviderModels } from "@ngriffin_uk/polychat-ai-models";

const MEDIA_TOOL_PROVIDERS = ["replicate", "workers-ai"];

export function mediaModelProperties(kind: string, output: "image" | "audio" | "video") {
  return {
    provider: {
      type: "string",
      description: `${kind} generation provider`,
      enum: [...MEDIA_TOOL_PROVIDERS],
    },
    model: {
      type: "string",
      description: `Specific ${kind.toLowerCase()} generation model to use`,
      enum: MEDIA_TOOL_PROVIDERS.flatMap((provider) =>
        getModelIdsByOutput(getProviderModels(provider), provider, output),
      ).sort((left, right) => left.localeCompare(right)),
    },
  };
}

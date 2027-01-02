import { WorkersAiInferenceProvider } from "../capabilities/inference/index.js";
import type { AiProviderRegistry, ProviderRuntime } from "../runtime.js";

export function registerConversionProviders(
  registry: AiProviderRegistry,
  runtime: ProviderRuntime,
): void {
  registry.register("conversion", {
    name: "workers-ai",
    aliases: ["workers"],
    create: () => new WorkersAiInferenceProvider(runtime),
    metadata: { vendor: "Cloudflare", categories: ["conversion"], tags: ["markdown"] },
  });
}

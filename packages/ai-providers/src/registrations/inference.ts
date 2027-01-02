import { WorkersAiInferenceProvider } from "../capabilities/inference/index.js";
import type { AiProviderRegistry, ProviderRuntime } from "../runtime.js";

export function registerInferenceProviders(
  registry: AiProviderRegistry,
  runtime: ProviderRuntime,
): void {
  registry.register("inference", {
    name: "workers-ai",
    aliases: ["workers"],
    create: () => new WorkersAiInferenceProvider(runtime),
    metadata: { vendor: "Cloudflare", categories: ["inference"] },
  });
}

import type { EmbeddingProvider } from "../capabilities/embedding/index.js";
import {
  ModelEmbeddingProvider,
  WorkersAiEmbeddingProvider,
} from "../capabilities/embedding/providers/index.js";
import type { AiProviderRegistration, AiProviderRegistry, ProviderRuntime } from "../runtime.js";
import { chatProviders } from "./chat.js";

function embeddingProviders(runtime: ProviderRuntime): AiProviderRegistration<EmbeddingProvider>[] {
  return chatProviders(runtime).map((chat) => ({
    name: chat.name,
    aliases: chat.aliases,
    create: () =>
      chat.name === "workers-ai"
        ? new WorkersAiEmbeddingProvider(runtime)
        : new ModelEmbeddingProvider(runtime, chat.name),
    metadata: { vendor: chat.metadata?.vendor, categories: ["embedding"] },
  }));
}

export function registerEmbeddingProviders(
  registry: AiProviderRegistry,
  runtime: ProviderRuntime,
): void {
  for (const registration of embeddingProviders(runtime)) {
    registry.register("embedding", registration);
  }
}

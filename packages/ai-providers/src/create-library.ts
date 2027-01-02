import type { ProviderHost } from "./host.js";
import {
  ProviderLibrary,
  type ProviderBootstrappers,
  type ProviderCategoryDecorators,
  type ProviderDecorator,
  type ProviderErrorMapper,
} from "./library.js";
import { registerAudioProviders } from "./registrations/audio.js";
import { registerBatchProviders } from "./registrations/batch.js";
import { registerChatProviders } from "./registrations/chat.js";
import { registerConversionProviders } from "./registrations/conversion.js";
import { registerDecisionProviders } from "./registrations/decision.js";
import { registerEmbeddingProviders } from "./registrations/embedding.js";
import { registerExtractionProviders } from "./registrations/extraction.js";
import { registerGuardrailProviders } from "./registrations/guardrails.js";
import { registerInferenceProviders } from "./registrations/inference.js";
import { registerMediaProviders } from "./registrations/media.js";
import { registerOcrProviders } from "./registrations/ocr.js";
import { registerRealtimeProviders } from "./registrations/realtime.js";
import { registerRerankingProviders } from "./registrations/reranking.js";
import { registerResearchProviders } from "./registrations/research.js";
import { registerSearchProviders } from "./registrations/search.js";
import { registerTranscriptionProviders } from "./registrations/transcription.js";
import type {
  AiProviderMap,
  AiProviderResolver,
  ProviderFactoryContext,
  ProviderRuntime,
} from "./runtime.js";

export interface CreateProviderLibraryOptions<
  TMap extends AiProviderMap,
  TContext extends ProviderFactoryContext,
> {
  host: ProviderHost;
  bootstrappers?: ProviderBootstrappers<TMap, TContext>;
  decorate?: ProviderDecorator<TMap, TContext>;
  decorators?: ProviderCategoryDecorators<TMap, TContext>;
  mapError?: ProviderErrorMapper;
}

export function createAiProviderBootstrappers(
  runtime: ProviderRuntime,
): ProviderBootstrappers<AiProviderMap, ProviderFactoryContext> {
  return {
    audio: [(registry) => registerAudioProviders(registry, runtime)],
    batch: [(registry) => registerBatchProviders(registry, runtime)],
    chat: [(registry) => registerChatProviders(registry, runtime)],
    conversion: [(registry) => registerConversionProviders(registry, runtime)],
    decision: [(registry) => registerDecisionProviders(registry, runtime)],
    embedding: [(registry) => registerEmbeddingProviders(registry, runtime)],
    extraction: [(registry) => registerExtractionProviders(registry, runtime)],
    guardrails: [(registry) => registerGuardrailProviders(registry, runtime)],
    image: [(registry) => registerMediaProviders(registry, runtime, "image")],
    inference: [(registry) => registerInferenceProviders(registry, runtime)],
    music: [(registry) => registerMediaProviders(registry, runtime, "music")],
    ocr: [(registry) => registerOcrProviders(registry, runtime)],
    realtime: [(registry) => registerRealtimeProviders(registry, runtime)],
    research: [(registry) => registerResearchProviders(registry, runtime)],
    reranking: [(registry) => registerRerankingProviders(registry, runtime)],
    search: [(registry) => registerSearchProviders(registry, runtime)],
    transcription: [(registry) => registerTranscriptionProviders(registry, runtime)],
    video: [(registry) => registerMediaProviders(registry, runtime, "video")],
  };
}

export function createProviderLibrary<
  TMap extends AiProviderMap,
  TContext extends ProviderFactoryContext,
>(options: CreateProviderLibraryOptions<TMap, TContext>): ProviderLibrary<TMap, TContext> {
  const runtime: ProviderRuntime = {
    get host() {
      return options.host;
    },
    get providers(): AiProviderResolver {
      return library;
    },
  };
  const library = new ProviderLibrary<TMap, TContext>({
    bootstrappers: mergeBootstrappers(
      createAiProviderBootstrappers(runtime),
      options.bootstrappers,
    ),
    decorate: options.decorate,
    decorators: options.decorators,
    mapError: options.mapError,
  });

  return library;
}

function mergeBootstrappers<TMap extends AiProviderMap, TContext extends ProviderFactoryContext>(
  base: ProviderBootstrappers<AiProviderMap, ProviderFactoryContext>,
  extra: ProviderBootstrappers<TMap, TContext> | undefined,
): ProviderBootstrappers<TMap, TContext> {
  const merged: ProviderBootstrappers<TMap, TContext> = {
    ...(base as ProviderBootstrappers<TMap, TContext>),
  };

  for (const category of Object.keys(extra ?? {}) as (keyof TMap & string)[]) {
    merged[category] = [...(merged[category] ?? []), ...(extra?.[category] ?? [])];
  }

  return merged;
}

import {
  ModelImageProvider,
  WorkersAiImageProvider,
} from "../capabilities/image/providers/index.js";
import { ModelMusicProvider } from "../capabilities/music/providers/index.js";
import { ModelVideoProvider } from "../capabilities/video/providers/index.js";
import type { AiProviderMap, AiProviderRegistry, ProviderRuntime } from "../runtime.js";
import { chatProviders } from "./chat.js";

type MediaCategory = "image" | "music" | "video";

const MEDIA_PROVIDERS: {
  [TCategory in MediaCategory]: (
    runtime: ProviderRuntime,
    name: string,
  ) => AiProviderMap[TCategory];
} = {
  image: (runtime, name) =>
    name === "workers-ai"
      ? new WorkersAiImageProvider(runtime)
      : new ModelImageProvider(runtime, name),
  music: (runtime, name) => new ModelMusicProvider(runtime, name),
  video: (runtime, name) => new ModelVideoProvider(runtime, name),
};

export function registerMediaProviders<TCategory extends MediaCategory>(
  registry: AiProviderRegistry,
  runtime: ProviderRuntime,
  category: TCategory,
): void {
  for (const { name, aliases, metadata } of chatProviders(runtime)) {
    registry.register(category, {
      name,
      aliases,
      create: () => MEDIA_PROVIDERS[category](runtime, name),
      metadata: { vendor: metadata?.vendor, categories: [category] },
    });
  }
}

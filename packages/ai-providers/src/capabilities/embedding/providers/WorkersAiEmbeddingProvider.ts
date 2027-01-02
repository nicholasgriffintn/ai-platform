import { parseEmbeddingVectors } from "@ngriffin_uk/polychat-utility-server/embeddings";

import type { ProviderRuntime } from "../../../runtime.js";
import type { EmbeddingProvider, EmbeddingRequest, EmbeddingResult } from "../index.js";

export class WorkersAiEmbeddingProvider implements EmbeddingProvider {
  readonly name = "workers-ai";

  constructor(private readonly runtime: ProviderRuntime) {}

  async embed({ env, user, model, input, cacheTtl }: EmbeddingRequest): Promise<EmbeddingResult> {
    const response = await this.runtime.providers.resolve("inference", this.name, { env }).run({
      env,
      user,
      model,
      input: { text: [...input] },
      gateway: cacheTtl === undefined ? undefined : { skipCache: false, cacheTtl },
    });

    return { vectors: parseEmbeddingVectors(response, "Workers AI returned no embeddings") };
  }
}

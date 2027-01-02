import { isRecord } from "@ngriffin_uk/polychat-utility-core";
import { parseOpenAiEmbeddingVectors } from "@ngriffin_uk/polychat-utility-server/embeddings";

import type { ProviderRuntime } from "../../../runtime.js";
import type { EmbeddingProvider, EmbeddingRequest, EmbeddingResult } from "../index.js";

export class ModelEmbeddingProvider implements EmbeddingProvider {
  constructor(
    private readonly runtime: ProviderRuntime,
    readonly name: string,
  ) {}

  async embed({
    env,
    user,
    model,
    input,
    completion_id,
  }: EmbeddingRequest): Promise<EmbeddingResult> {
    const raw: unknown = await this.runtime.providers
      .resolve("chat", this.name, { env, user })
      .getResponse(
        {
          env,
          model,
          provider: this.name,
          completion_id,
          messages: [],
          context: { env, user },
          body: { input: [...input] },
        },
        user?.id,
      );

    return {
      vectors: parseOpenAiEmbeddingVectors(
        raw,
        input.length,
        `Invalid embedding response from ${this.name}`,
      ),
      usage: isRecord(raw) ? raw.usage : undefined,
    };
  }
}

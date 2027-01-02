import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { Embedder, EmbeddingQueryResult, VectorStore } from "~/types";

export const queryEmbeddingRuntime = async ({
  embedder,
  vectorStore,
  query,
  type,
  scopeTag,
}: {
  embedder: Embedder;
  vectorStore: VectorStore;
  query: string;
  type?: string;
  scopeTag: string;
}): Promise<EmbeddingQueryResult> => {
  try {
    return await vectorStore.getMatches(await embedder.embedQuery(query), {
      scopeTag,
      contentType: type,
      topK: 15,
      returnMetadata: "none",
    });
  } catch {
    throw new AssistantError(
      "Embedding provider could not search the vector index",
      ErrorType.PROVIDER_ERROR,
      502,
    );
  }
};

import { mapWithConcurrency } from "@ngriffin_uk/polychat-utility-server/async";

import type { Embedder, EmbeddingVector } from "~/types";

const EMBEDDING_GENERATION_CONCURRENCY = 8;

export interface PendingEmbeddingChunk {
  id: string;
  vectorId: string;
  index: number;
  content: string;
  metadata?: Record<string, unknown>;
}

export interface PendingEmbeddingDocument {
  documentId: string;
  logicalId: string;
  content: string;
  title: string;
  chunks: PendingEmbeddingChunk[];
}

export const generateEmbeddingVectors = async (
  embedder: Embedder,
  documentId: string,
  type: string,
  chunks: PendingEmbeddingChunk[],
): Promise<EmbeddingVector[]> =>
  mapWithConcurrency(chunks, EMBEDDING_GENERATION_CONCURRENCY, async (chunk) => {
    const trustedMetadata = {
      documentId,
      chunkId: chunk.id,
      chunkIndex: chunk.index,
      type,
    };

    return {
      id: chunk.vectorId,
      values: await embedder.embedDocument(chunk.content),
      metadata: trustedMetadata,
      content: chunk.content,
    };
  });

export type EmbeddingMetadata = Record<string, unknown>;

export type NumericEmbeddingVector = number[] | Float32Array | Float64Array;
export type NumericEmbeddingQuery = ReadonlyArray<number> | Float32Array | Float64Array;

export type EmbeddingDistanceMetric =
  | "cosine"
  | "dot-product"
  | "euclidean"
  | "provider-configured"
  | "unknown";
export type EmbeddingTaskMode = "symmetric" | "asymmetric" | "unknown";

export interface EmbeddingProviderTarget {
  provider: string;
  target: string;
  model: string;
  vectorSpace: string;
  vectorSpaceVersion: string;
}

export interface EmbeddingRuntimeTarget {
  embeddingProvider: string;
  providerTarget: string;
  model: string;
  dimensions: number;
  distanceMetric: EmbeddingDistanceMetric;
  taskMode: EmbeddingTaskMode;
  vectorSpace: string;
  vectorSpaceVersion: string;
}

export type EmbeddingVector = {
  id: string;
  values: NumericEmbeddingVector;
  metadata: EmbeddingMetadata;
  content?: string;
};

export type EmbeddingMatch = {
  id: string;
  score: number;
  metadata: EmbeddingMetadata;
  title?: string;
  content?: string;
};

export type EmbeddingQueryResult = {
  matches: EmbeddingMatch[];
  count: number;
};

export type EmbeddingMutationResult = {
  status: string;
  error: string | null;
};

export interface EmbeddingScopeOptions {
  scopeTag?: string;
  contentType?: string;
  filter?: Record<string, unknown>;
}

export interface EmbeddingWriteOptions extends EmbeddingScopeOptions {}

export interface EmbeddingQueryOptions extends EmbeddingScopeOptions {
  topK?: number;
  returnValues?: boolean;
  returnMetadata?: "none" | "indexed" | "all";
}

export interface Embedder {
  embedDocument(content: string): Promise<number[]>;
  embedQuery(content: string): Promise<number[]>;
}

export interface VectorStore {
  insert(
    embeddings: EmbeddingVector[],
    options?: EmbeddingWriteOptions,
  ): Promise<EmbeddingMutationResult>;

  delete(ids: string[]): Promise<EmbeddingMutationResult>;

  getMatches(
    queryVector: NumericEmbeddingQuery,
    options?: EmbeddingQueryOptions,
  ): Promise<EmbeddingQueryResult>;
}

export interface EmbeddingRuntime {
  embedder: Embedder;
  vectorStore: VectorStore;
}

import type { ProviderEnv, ProviderUser } from "../../env.js";

export interface EmbeddingRequest {
  env: ProviderEnv;
  user?: Pick<ProviderUser, "id">;
  model: string;
  input: readonly string[];
  cacheTtl?: number;
  completion_id?: string;
}

export interface EmbeddingResult {
  vectors: number[][];
  usage?: unknown;
}

export interface EmbeddingProvider {
  readonly name: string;
  embed(request: EmbeddingRequest): Promise<EmbeddingResult>;
}

export * from "./providers/index.js";

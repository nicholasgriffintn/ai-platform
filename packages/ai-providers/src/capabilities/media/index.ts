import type { ProviderEnv, ProviderUser } from "../../env.js";

export interface MediaGenerationRequest {
  prompt: string;
  env: ProviderEnv;
  user?: ProviderUser;
  completion_id?: string;
  app_url?: string;
  model?: string;
  metadata?: Record<string, unknown>;
}

export interface MediaGenerationResult {
  key?: string;
  url?: string;
  status?: string;
  metadata?: Record<string, unknown>;
  raw?: unknown;
}

export interface MediaProvider<TRequest extends MediaGenerationRequest> {
  name: string;
  generate(request: TRequest): Promise<MediaGenerationResult>;
}

import type { Response as WorkersResponse } from "@cloudflare/workers-types";

import type { ProviderAccess } from "../../credentials.js";

export interface InferenceGatewayOptions {
  skipCache?: boolean;
  cacheTtl?: number;
  metadata?: Record<string, string | number | boolean | bigint | null>;
}

export interface InferenceRequest extends ProviderAccess {
  model: string;
  input: Record<string, unknown>;
  gateway?: InferenceGatewayOptions;
}

export interface InferenceConnectionRequest extends ProviderAccess {
  model: string;
  input: Record<string, string>;
}

export interface InferenceProvider {
  readonly name: string;
  run(request: InferenceRequest): Promise<unknown>;
  connect?(request: InferenceConnectionRequest): Promise<Response | WorkersResponse>;
}

export * from "./providers/index.js";

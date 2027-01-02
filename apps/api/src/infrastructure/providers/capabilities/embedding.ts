import { WORKERS_EMBEDDING_PROVIDER } from "~/config/storage";
import type { IEnv, IUser } from "~/types";

import { isProviderAvailable } from "../credentials";
import { providerLibrary } from "../library";

export interface EmbedTextsRequest {
  env: IEnv;
  user?: IUser | null;
  model: string;
  input: readonly string[];
  cacheTtl?: number;
}

export function canEmbedTexts(env: IEnv, user?: IUser | null): Promise<boolean> {
  return isProviderAvailable({
    env,
    user: user ?? undefined,
    providerName: WORKERS_EMBEDDING_PROVIDER,
  });
}

export async function embedTexts({
  env,
  user: requestUser,
  ...request
}: EmbedTextsRequest): Promise<number[][]> {
  if (request.input.length === 0) {
    return [];
  }

  const user = requestUser ?? undefined;
  const { vectors } = await providerLibrary
    .resolve("embedding", WORKERS_EMBEDDING_PROVIDER, { env, user })
    .embed({ env, user, ...request });

  return vectors;
}

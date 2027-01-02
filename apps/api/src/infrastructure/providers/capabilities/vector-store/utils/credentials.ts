import { parseAwsCredentials } from "@ngriffin_uk/polychat-ai-providers";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { UserSettingsRepository } from "~/modules/user/infrastructure/UserSettingsRepository";
import type { IEnv } from "~/types";

import { getEmbeddingCredentialFingerprint } from "./scope";

export type AwsVectorStoreName = "s3vectors" | "dynamodb-vectors";

export interface VectorStoreCredentials {
  accessKey: string;
  secretKey: string;
  fingerprint: string;
}

export async function readVectorStoreCredentials(
  env: IEnv,
  userId: number,
  store: AwsVectorStoreName,
): Promise<VectorStoreCredentials> {
  const apiKey = await new UserSettingsRepository(env).getProviderApiKey(userId, store);

  if (!apiKey) {
    throw new AssistantError(
      `${store} credentials are not configured`,
      ErrorType.CONFIGURATION_ERROR,
      503,
    );
  }

  return {
    ...parseAwsCredentials(apiKey),
    fingerprint: await getEmbeddingCredentialFingerprint(env.EMBEDDING_SCOPE_SECRET, apiKey),
  };
}

export async function requireRecordedCredentials(
  env: IEnv,
  userId: number,
  store: AwsVectorStoreName,
  recordedFingerprint: string,
): Promise<VectorStoreCredentials> {
  const credentials = await readVectorStoreCredentials(env, userId, store);

  if (credentials.fingerprint !== recordedFingerprint) {
    throw new AssistantError(
      `${store} credentials changed after the target was recorded`,
      ErrorType.CONFIGURATION_ERROR,
      503,
    );
  }

  return credentials;
}

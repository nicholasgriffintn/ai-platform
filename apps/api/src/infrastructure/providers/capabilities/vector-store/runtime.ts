import { estimateTextTokens } from "@ngriffin_uk/polychat-ai-providers";
import { withEmbeddingTelemetry } from "@ngriffin_uk/polychat-ai-telemetry";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";
import type z from "zod/v4";

import {
  EMBEDDING_VECTOR_SPACE_VERSION,
  WORKERS_EMBEDDING_MODEL,
  WORKERS_EMBEDDING_PROVIDER,
} from "~/config/storage";
import type {
  Embedder,
  EmbeddingProviderTarget,
  EmbeddingRuntime,
  EmbeddingRuntimeTarget,
  IEnv,
  IUser,
  IUserSettings,
  VectorStore,
} from "~/types";

import { providerLibrary } from "../../library";
import { embedTexts } from "../embedding";
import {
  embeddingRuntimeTargetsEqual,
  toEmbeddingProviderTarget,
  toEmbeddingRuntimeTarget,
  VECTORIZE_TARGET,
} from "./target";
import { type AwsVectorStoreName, readVectorStoreCredentials } from "./utils/credentials";
import {
  recordedDynamoDbVectorTargetSchema,
  recordedS3VectorTargetSchema,
} from "./utils/recorded-targets";

const EMBEDDING_CACHE_TTL_SECONDS = 60 * 60 * 24 * 3;

const RECORDED_TARGET_SCHEMAS = {
  s3vectors: recordedS3VectorTargetSchema,
  "dynamodb-vectors": recordedDynamoDbVectorTargetSchema,
} satisfies Record<AwsVectorStoreName, z.ZodType<{ indexName: string }>>;

function readStoreSettings(store: AwsVectorStoreName, settings: IUserSettings) {
  return store === "s3vectors"
    ? {
        bucketName: settings.s3vectors_bucket_name,
        indexName: settings.s3vectors_index_name,
        region: settings.s3vectors_region,
      }
    : {
        tableName: settings.dynamodb_vectors_table_name,
        indexName: settings.dynamodb_vectors_index_name,
        region: settings.dynamodb_vectors_region,
      };
}

export async function resolveEmbeddingRuntimeTarget(
  env: IEnv,
  user: IUser,
  settings: IUserSettings,
): Promise<EmbeddingRuntimeTarget> {
  const store = settings.embedding_provider || "vectorize";

  if (store === "vectorize") {
    return toEmbeddingRuntimeTarget(VECTORIZE_TARGET);
  }

  if (store !== "s3vectors" && store !== "dynamodb-vectors") {
    throw new AssistantError(
      `${store} is not a supported vector store`,
      ErrorType.CONFIGURATION_ERROR,
      503,
    );
  }

  const configured = readStoreSettings(store, settings);
  const { fingerprint } = await readVectorStoreCredentials(env, user.id, store);
  const target = RECORDED_TARGET_SCHEMAS[store].safeParse({
    ...configured,
    region: configured.region || env.AWS_REGION || "us-east-1",
    credentialFingerprint: fingerprint,
  });

  if (!target.success) {
    throw new AssistantError(
      `The ${store} location and region are missing or invalid`,
      ErrorType.CONFIGURATION_ERROR,
      400,
    );
  }

  return toEmbeddingRuntimeTarget({
    provider: store,
    target: JSON.stringify(target.data),
    model: WORKERS_EMBEDDING_MODEL,
    vectorSpace: target.data.indexName,
    vectorSpaceVersion: EMBEDDING_VECTOR_SPACE_VERSION,
  });
}

function readStoreConfig(target: EmbeddingProviderTarget): unknown {
  if (target.provider === "vectorize") {
    if (
      target.target === VECTORIZE_TARGET.target &&
      target.vectorSpace === VECTORIZE_TARGET.vectorSpace
    ) {
      return undefined;
    }
  } else if (target.provider === "s3vectors" || target.provider === "dynamodb-vectors") {
    const recorded = RECORDED_TARGET_SCHEMAS[target.provider].safeParse(
      safeParseJson(target.target),
    );

    if (recorded.success && recorded.data.indexName === target.vectorSpace) {
      return recorded.data;
    }
  }

  throw new AssistantError(
    "The stored vector target is not supported",
    ErrorType.CONFIGURATION_ERROR,
    500,
  );
}

function createEmbedder(env: IEnv, user: IUser, settings: IUserSettings): Embedder {
  const embed = async (content: string): Promise<number[]> => {
    if (!content.trim()) {
      throw new AssistantError("Embedding content must not be empty", ErrorType.PARAMS_ERROR, 400);
    }

    const vectors = await embedTexts({
      env,
      user,
      model: WORKERS_EMBEDDING_MODEL,
      input: [content],
      cacheTtl: EMBEDDING_CACHE_TTL_SECONDS,
    });
    const [vector] = vectors;

    if (!vector || vectors.length !== 1) {
      throw new AssistantError(
        "Embedding provider returned an invalid vector",
        ErrorType.PROVIDER_ERROR,
        502,
      );
    }

    return vector;
  };

  return withEmbeddingTelemetry(
    { embedDocument: embed, embedQuery: embed },
    {
      env,
      identity: { user, userTrackingEnabled: settings.tracking_enabled },
      provider: WORKERS_EMBEDDING_PROVIDER,
      model: WORKERS_EMBEDDING_MODEL,
      estimateInputTokens: estimateTextTokens,
    },
  );
}

export function getEmbeddingRuntimeForTarget(
  env: IEnv,
  user: IUser,
  settings: IUserSettings,
  target: EmbeddingRuntimeTarget,
): EmbeddingRuntime {
  const providerTarget = toEmbeddingProviderTarget(target);

  if (!embeddingRuntimeTargetsEqual(target, toEmbeddingRuntimeTarget(providerTarget))) {
    throw new AssistantError(
      "Embedding runtime target is not supported",
      ErrorType.CONFIGURATION_ERROR,
      503,
    );
  }

  const config = readStoreConfig(providerTarget);
  const vectorStore: VectorStore = providerLibrary.resolve(
    "vector_store",
    providerTarget.provider,
    { env, user, config },
  );

  return { embedder: createEmbedder(env, user, settings), vectorStore };
}

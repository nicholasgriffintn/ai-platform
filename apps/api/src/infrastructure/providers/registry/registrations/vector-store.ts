import { ensureConfig, ensureEnv, ensureUser } from "@ngriffin_uk/polychat-ai-providers";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { VectorStore } from "~/types";

import { DynamoDbVectorStore } from "../../capabilities/vector-store/providers/DynamoDbVectorStore";
import { S3VectorStore } from "../../capabilities/vector-store/providers/S3VectorStore";
import { VectorizeVectorStore } from "../../capabilities/vector-store/providers/VectorizeVectorStore";
import { requireRecordedCredentials } from "../../capabilities/vector-store/utils/credentials";
import { DynamoDbVectorClient } from "../../capabilities/vector-store/utils/dynamodb-client";
import type {
  RecordedDynamoDbVectorTarget,
  RecordedS3VectorTarget,
} from "../../capabilities/vector-store/utils/recorded-targets";
import type { ProviderRegistration, ProviderRegistry } from "../types";

const vectorStores: ProviderRegistration<VectorStore>[] = [
  {
    name: "vectorize",
    lifecycle: "transient",
    create: (context) => {
      const { VECTOR_DB } = ensureEnv(context);

      if (!VECTOR_DB) {
        throw new AssistantError(
          "The Vectorize binding is not configured",
          ErrorType.CONFIGURATION_ERROR,
          503,
        );
      }

      return new VectorizeVectorStore(VECTOR_DB);
    },
    metadata: { vendor: "Cloudflare", categories: ["vector_store"] },
  },
  {
    name: "s3vectors",
    lifecycle: "transient",
    create: (context) => {
      const env = ensureEnv(context);
      const user = ensureUser(context);
      const target = ensureConfig<RecordedS3VectorTarget>(context);

      return new S3VectorStore(target, () =>
        requireRecordedCredentials(env, user.id, "s3vectors", target.credentialFingerprint),
      );
    },
    metadata: { vendor: "AWS S3", categories: ["vector_store"] },
  },
  {
    name: "dynamodb-vectors",
    lifecycle: "transient",
    create: (context) => {
      const env = ensureEnv(context);
      const user = ensureUser(context);
      const target = ensureConfig<RecordedDynamoDbVectorTarget>(context);

      return new DynamoDbVectorStore(
        new DynamoDbVectorClient(target, () =>
          requireRecordedCredentials(
            env,
            user.id,
            "dynamodb-vectors",
            target.credentialFingerprint,
          ),
        ),
      );
    },
    metadata: { vendor: "AWS DynamoDB", categories: ["vector_store"] },
  },
];

export function registerVectorStores(registry: ProviderRegistry): void {
  for (const registration of vectorStores) {
    registry.register("vector_store", registration);
  }
}

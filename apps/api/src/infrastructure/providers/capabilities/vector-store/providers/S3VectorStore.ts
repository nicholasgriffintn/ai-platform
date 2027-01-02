import { formatProviderError } from "@ngriffin_uk/polychat-ai-providers";
import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { paginate } from "@ngriffin_uk/polychat-utility-server/arrays";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { toStringValue } from "@ngriffin_uk/polychat-utility-server/strings";
import { AwsClient } from "aws4fetch";
import { z } from "zod/v4";

import type {
  EmbeddingMutationResult,
  EmbeddingQueryOptions,
  EmbeddingQueryResult,
  EmbeddingVector,
  EmbeddingWriteOptions,
  NumericEmbeddingQuery,
  VectorStore,
} from "~/types";

import type { VectorStoreCredentials } from "../utils/credentials";
import type { RecordedS3VectorTarget } from "../utils/recorded-targets";
import {
  buildS3VectorsMetadataFilter,
  requireEmbeddingScopeTag,
  withEmbeddingScopeMetadata,
} from "../utils/scope";

const logger = getLogger({ prefix: "lib/embedding/s3vectors" });
const MAX_S3_VECTOR_DELETE_KEYS = 500;

const s3QueryVectorsResponseSchema = z.object({
  vectors: z
    .array(
      z.object({
        key: z.string(),
        distance: z.number().optional(),
        metadata: z.record(z.string(), z.unknown()).optional(),
      }),
    )
    .optional(),
});

export class S3VectorStore implements VectorStore {
  private readonly endpoint: string;

  constructor(
    private readonly location: Omit<RecordedS3VectorTarget, "credentialFingerprint">,
    private readonly getCredentials: () => Promise<VectorStoreCredentials>,
  ) {
    this.endpoint = `https://s3vectors.${location.region}.api.aws`;
  }

  private async getAwsClient(): Promise<AwsClient> {
    const { accessKey, secretKey } = await this.getCredentials();

    return new AwsClient({
      accessKeyId: accessKey,
      secretAccessKey: secretKey,
      region: this.location.region,
      service: "s3vectors",
    });
  }

  async insert(
    embeddings: EmbeddingVector[],
    options: EmbeddingWriteOptions = {},
  ): Promise<EmbeddingMutationResult> {
    requireEmbeddingScopeTag(options);
    logger.debug("Inserting embeddings into S3 Vectors", {
      count: embeddings.length,
    });

    const url = `${this.endpoint}/PutVectors`;

    const vectors = embeddings.map((embedding) => ({
      key: embedding.id,
      data: {
        float32: embedding.values,
      },
      metadata: withEmbeddingScopeMetadata(embedding.metadata, options),
    }));

    const body = JSON.stringify({
      vectorBucketName: this.location.bucketName,
      indexName: this.location.indexName,
      vectors,
    });

    const aws = await this.getAwsClient();
    const response = await aws.fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body,
    });

    if (!response.ok) {
      throw new AssistantError(
        await formatProviderError(response, "S3 Vectors API error"),
        ErrorType.PROVIDER_ERROR,
        response.status,
      );
    }

    logger.debug("S3 Vectors insert response", { status: "success" });

    return {
      status: "success",
      error: null,
    };
  }

  async delete(ids: string[]): Promise<{ status: string; error: string | null }> {
    try {
      logger.debug("Deleting embeddings from S3 Vectors", { count: ids.length });
      const url = `${this.endpoint}/DeleteVectors`;
      const aws = await this.getAwsClient();

      await Promise.all(
        paginate(ids, MAX_S3_VECTOR_DELETE_KEYS).map(async (keys) => {
          const response = await aws.fetch(url, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              vectorBucketName: this.location.bucketName,
              indexName: this.location.indexName,
              keys,
            }),
          });

          if (!response.ok) {
            throw new AssistantError(
              await formatProviderError(response, "S3 Vectors API error"),
              ErrorType.PROVIDER_ERROR,
              response.status,
            );
          }
        }),
      );

      logger.debug("S3 Vectors delete response", { status: "success" });

      return {
        status: "success",
        error: null,
      };
    } catch {
      logger.error("S3 Vectors delete failed");

      return {
        status: "error",
        error: "S3 Vectors delete failed",
      };
    }
  }

  async getMatches(
    queryVector: NumericEmbeddingQuery,
    options: EmbeddingQueryOptions = {},
  ): Promise<EmbeddingQueryResult> {
    requireEmbeddingScopeTag(options);
    logger.debug("Querying S3 Vectors");
    const url = `${this.endpoint}/QueryVectors`;
    const float32 = Array.from(queryVector);

    if (float32.length === 0 || float32.some((value) => !Number.isFinite(value))) {
      throw new AssistantError("Invalid query vector", ErrorType.PARAMS_ERROR, 400);
    }

    const request: Record<string, unknown> = {
      vectorBucketName: this.location.bucketName,
      indexName: this.location.indexName,
      topK: options.topK ?? 15,
      returnDistance: true,
      returnMetadata: options.returnMetadata !== undefined && options.returnMetadata !== "none",
      queryVector: {
        float32,
      },
    };

    const metadataFilter = buildS3VectorsMetadataFilter(options);

    if (metadataFilter) {
      request.filter = metadataFilter;
    }

    const body = JSON.stringify(request);

    const aws = await this.getAwsClient();
    const response = await aws.fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body,
    });

    if (!response.ok) {
      throw new AssistantError(
        await formatProviderError(response, "S3 Vectors API error"),
        ErrorType.PROVIDER_ERROR,
        response.status,
      );
    }

    const { vectors = [] } = s3QueryVectorsResponseSchema.parse(await response.json());

    logger.debug("S3 Vectors query completed", { count: vectors.length });

    return {
      matches: vectors.map(({ key, distance, metadata = {} }) => ({
        id: key,
        score: 1 - (distance ?? 0),
        title: toStringValue(metadata.title, ""),
        content: toStringValue(metadata.content, ""),
        metadata,
      })),
      count: vectors.length,
    };
  }
}

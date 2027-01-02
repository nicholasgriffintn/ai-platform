import type { Vectorize } from "@cloudflare/workers-types";
import { addInfraUsage } from "@ngriffin_uk/polychat-ai-billing";
import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { paginate } from "@ngriffin_uk/polychat-utility-server/arrays";
import { AssistantError } from "@ngriffin_uk/polychat-utility-server/errors";

import type {
  EmbeddingMutationResult,
  EmbeddingQueryOptions,
  EmbeddingQueryResult,
  EmbeddingVector,
  EmbeddingWriteOptions,
  NumericEmbeddingQuery,
  VectorStore,
} from "~/types";

import {
  buildVectorizeMetadataFilter,
  requireEmbeddingScopeTag,
  withEmbeddingScopeMetadata,
} from "../utils/scope";

const logger = getLogger({ prefix: "lib/embedding/vectorize" });
const MAX_VECTORIZE_DELETE_IDS = 500;

export class VectorizeVectorStore implements VectorStore {
  constructor(private readonly vectors: Vectorize) {}

  async insert(
    embeddings: EmbeddingVector[],
    options: EmbeddingWriteOptions = {},
  ): Promise<EmbeddingMutationResult> {
    const scopeTag = requireEmbeddingScopeTag(options);

    try {
      logger.debug("Inserting embeddings into Vectorize Vector DB", {
        count: embeddings.length,
      });

      await this.vectors.upsert(
        embeddings.map((embedding) => ({
          id: embedding.id,
          values: embedding.values,
          metadata: withEmbeddingScopeMetadata(embedding.metadata, options),
          namespace: scopeTag,
        })),
      );

      addInfraUsage(
        "vectorize_stored_dimensions",
        embeddings.reduce((total, embedding) => total + embedding.values.length, 0),
      );

      logger.debug("Vectorize Vector DB upsert response", {
        status: "success",
      });

      return {
        status: "success",
        error: null,
      };
    } catch (error) {
      logger.error("Failed to insert Vectorize embeddings");
      throw error instanceof Error ? error : new AssistantError("Vector DB insert failed");
    }
  }

  async delete(ids: string[]) {
    try {
      logger.debug("Deleting embeddings from Vectorize Vector DB", { count: ids.length });
      await Promise.all(
        paginate(ids, MAX_VECTORIZE_DELETE_IDS).map((page) => this.vectors.deleteByIds(page)),
      );

      return {
        status: "success",
        error: null,
      };
    } catch (error) {
      logger.error("Failed to delete Vectorize embeddings");
      throw error instanceof Error ? error : new AssistantError("Vector DB delete failed");
    }
  }

  async getMatches(
    queryVector: NumericEmbeddingQuery,
    options: EmbeddingQueryOptions = {},
  ): Promise<EmbeddingQueryResult> {
    logger.debug("Querying Vectorize Vector DB");
    const scopeTag = requireEmbeddingScopeTag(options);
    const metadataFilter = buildVectorizeMetadataFilter(options);
    const queryOptions = {
      topK: options.topK ?? 15,
      returnValues: options.returnValues ?? false,
      returnMetadata: options.returnMetadata ?? "none",
      namespace: scopeTag,
      ...(metadataFilter && { filter: metadataFilter }),
    };
    const queryValues = Array.from(queryVector);
    const matches = await this.vectors.query(queryValues, queryOptions);

    addInfraUsage("vectorize_queried_dimensions", queryValues.length * (1 + queryOptions.topK));

    logger.debug("Vectorize Vector DB query completed", { count: matches.matches?.length || 0 });

    return {
      matches:
        matches.matches?.map((match) => ({
          id: match.id,
          score: match.score || 0,
          metadata: match.metadata || {},
        })) || [],
      count: matches.matches?.length || 0,
    };
  }
}

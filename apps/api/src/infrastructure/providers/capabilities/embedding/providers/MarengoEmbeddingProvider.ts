import type { Vectorize } from "@cloudflare/workers-types";
import { requireProviderPayload } from "@ngriffin_uk/polychat-ai-providers";
import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { paginate } from "@ngriffin_uk/polychat-utility-server/arrays";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";
import { z } from "zod/v4";

import { createServiceContext } from "~/infrastructure/context/serviceContext";
import {
  requireEmbeddingScopeTag,
  withEmbeddingScopeMetadata,
} from "~/infrastructure/providers/capabilities/embedding/utils/scope";
import { resolveModelConfig } from "~/modules/models/application/resolve";
import type {
  EmbeddingQueryVectorResult,
  MessageContent,
  EmbeddingMutationResult,
  EmbeddingProvider,
  EmbeddingQueryOptions,
  EmbeddingQueryResult,
  EmbeddingVector,
  EmbeddingWriteOptions,
  IEnv,
  IUser,
  NumericEmbeddingQuery,
} from "~/types";

import { getChatProvider } from "../../chat";

const logger = getLogger({ prefix: "lib/embedding/marengo" });
const MAX_VECTORIZE_DELETE_IDS = 500;

export interface MarengoEmbeddingProviderConfig {
  vector_db: Vectorize;
}

const marengoResponseSchema = z.object({
  embedding: z.array(z.number()),
  embeddingOption: z.unknown(),
  startSec: z.number().nullish(),
  endSec: z.number().nullish(),
});

export class MarengoEmbeddingProvider implements EmbeddingProvider {
  private vector_db: Vectorize;
  private env: IEnv;
  private user?: IUser;

  constructor(config: MarengoEmbeddingProviderConfig, env: IEnv, user?: IUser) {
    this.vector_db = config.vector_db;
    this.env = env;
    this.user = user;
  }

  async generate(
    type: string,
    content: string,
    id: string,
    metadata: Record<string, unknown>,
  ): Promise<EmbeddingVector[]> {
    try {
      if (!type || !content || !id) {
        throw new AssistantError(
          "Missing type, content or id from request",
          ErrorType.PARAMS_ERROR,
        );
      }

      logger.debug("Generating embeddings with Marengo", { type });

      const marengoModelName = "marengo-embed";
      const marengoModelConfig = await resolveModelConfig(marengoModelName);
      const marengoProvider = getChatProvider(marengoModelConfig.provider, {
        env: this.env,
        user: this.user,
      });

      const requestContent: MessageContent[] = [{ type: "text", text: content }];

      if (typeof metadata.url === "string" && metadata.url && type === "video") {
        requestContent.push({
          type: "video_url",
          video_url: { url: metadata.url },
        });
      }

      const response = await marengoProvider.getResponse(
        {
          model: marengoModelConfig.matchingModel,
          env: this.env,
          context: createServiceContext({ env: this.env, user: this.user }),
          messages: [
            {
              role: "user",
              content: requestContent,
            },
          ],
        },
        this.user?.id,
      );

      const { response: responseData } = requireProviderPayload(response, "Marengo");
      const marengoResponse = marengoResponseSchema.safeParse(
        typeof responseData === "string" ? safeParseJson<unknown>(responseData) : responseData,
      ).data;

      if (!marengoResponse) {
        throw new AssistantError(
          "Invalid embedding format from Marengo",
          ErrorType.EXTERNAL_API_ERROR,
        );
      }

      const mergedMetadata = {
        ...metadata,
        type,
      };

      logger.debug("Marengo embedding generation completed");

      return [
        {
          id,
          values: marengoResponse.embedding,
          metadata: mergedMetadata,
        },
      ];
    } catch (error) {
      logger.error("Marengo embedding generation failed");
      throw error instanceof AssistantError
        ? error
        : new AssistantError("Marengo embedding generation failed", ErrorType.EXTERNAL_API_ERROR);
    }
  }

  async insert(
    embeddings: EmbeddingVector[],
    options: EmbeddingWriteOptions = {},
  ): Promise<EmbeddingMutationResult> {
    const scopeTag = requireEmbeddingScopeTag(options);

    try {
      logger.debug("Inserting embeddings into Marengo Vector DB", {
        count: embeddings.length,
      });
      await this.vector_db.upsert(
        embeddings.map((embedding) => ({
          id: embedding.id,
          values: embedding.values,
          metadata: withEmbeddingScopeMetadata(embedding.metadata, options),
          namespace: scopeTag,
        })),
      );

      logger.debug("Marengo Vector DB upsert response", {
        status: "success",
      });

      return {
        status: "success",
        error: null,
      };
    } catch {
      logger.error("Failed to insert Marengo embeddings");

      return {
        status: "error",
        error: "Marengo vector insert failed",
      };
    }
  }

  async delete(ids: string[]): Promise<EmbeddingMutationResult> {
    try {
      await Promise.all(
        paginate(ids, MAX_VECTORIZE_DELETE_IDS).map((page) => this.vector_db.deleteByIds(page)),
      );

      return {
        status: "success",
        error: null,
      };
    } catch {
      logger.error("Failed to delete Marengo embeddings");

      return {
        status: "error",
        error: "Marengo vector delete failed",
      };
    }
  }

  async getQuery(_query: string): Promise<EmbeddingQueryVectorResult> {
    throw new AssistantError(
      "Query operation not supported by Marengo provider",
      ErrorType.NOT_FOUND,
    );
  }

  async getMatches(
    _queryVector: NumericEmbeddingQuery,
    _options: EmbeddingQueryOptions = {},
  ): Promise<EmbeddingQueryResult> {
    throw new AssistantError(
      "Match operation not supported by Marengo provider",
      ErrorType.NOT_FOUND,
    );
  }
}

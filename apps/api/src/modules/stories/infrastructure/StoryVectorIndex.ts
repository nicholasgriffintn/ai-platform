import { isoToEpochSeconds } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { MULTILINGUAL_EMBEDDING_MODEL } from "~/config/storage";
import { canEmbedTexts, embedTexts } from "~/infrastructure/providers/capabilities/embedding";
import type { IEnv, IUser } from "~/types";

import { DevStoryVectorStore } from "./DevStoryVectorStore";
import { VectorizeStoryVectorStore, type StoryVectorStore } from "./StoryVectorStore";

export interface ArticleVectorMatch {
  id: string;
  score: number;
  storyId: string | null;
}

export interface StoryVectorMatch {
  id: string;
  score: number;
}

export interface ArticleVectorMetadata {
  storyId: string;
  outletId: string;
  topicKey: string | null;
  publishedAt: string;
}

export class StoryVectorIndex {
  private constructor(
    private readonly env: IEnv,
    private readonly articles: StoryVectorStore,
    private readonly stories: StoryVectorStore,
  ) {}

  static from(env: IEnv): StoryVectorIndex | null {
    if (env.DISCOVER_ARTICLE_VECTORS && env.DISCOVER_STORY_VECTORS) {
      return new StoryVectorIndex(
        env,
        new VectorizeStoryVectorStore(env.DISCOVER_ARTICLE_VECTORS),
        new VectorizeStoryVectorStore(env.DISCOVER_STORY_VECTORS),
      );
    }

    return env.ENV === "development" && env.DB
      ? new StoryVectorIndex(
          env,
          new DevStoryVectorStore(env, "articles"),
          new DevStoryVectorStore(env, "stories"),
        )
      : null;
  }

  static require(env: IEnv): StoryVectorIndex {
    const index = StoryVectorIndex.from(env);

    if (!index) {
      throw new AssistantError(
        "The story indexes are not configured",
        ErrorType.CONFIGURATION_ERROR,
        503,
      );
    }

    return index;
  }

  canEmbed(): Promise<boolean> {
    return canEmbedTexts(this.env);
  }

  embed(texts: readonly string[], user?: IUser | null): Promise<number[][]> {
    return embedTexts({
      env: this.env,
      user,
      model: MULTILINGUAL_EMBEDDING_MODEL,
      input: texts,
    });
  }

  async queryArticles(
    vector: readonly number[],
    window: { since: string; until: string },
    topK: number,
  ): Promise<ArticleVectorMatch[]> {
    const since = isoToEpochSeconds(window.since);
    const until = isoToEpochSeconds(window.until);
    const matches = await this.articles.query(vector, topK, { since, until });

    return matches.flatMap((match) => {
      const publishedAt = match.metadata.publishedAt;
      const storyId = match.metadata.storyId;

      return typeof publishedAt === "number" && publishedAt >= since && publishedAt <= until
        ? [
            {
              id: match.id,
              score: match.score,
              storyId: typeof storyId === "string" ? storyId : null,
            },
          ]
        : [];
    });
  }

  async upsertArticle(id: string, vector: readonly number[], metadata: ArticleVectorMetadata) {
    await this.articles.upsert(id, vector, {
      storyId: metadata.storyId,
      outletId: metadata.outletId,
      publishedAt: isoToEpochSeconds(metadata.publishedAt),
      ...(metadata.topicKey ? { topicKey: metadata.topicKey } : {}),
    });
  }

  async readStoryVector(storyId: string): Promise<number[] | null> {
    return this.stories.get(storyId);
  }

  async upsertStory(storyId: string, vector: readonly number[], lastArticleAt: string) {
    await this.stories.upsert(storyId, vector, {
      lastArticleAt: isoToEpochSeconds(lastArticleAt),
    });
  }

  async removeStory(storyId: string): Promise<void> {
    await this.stories.remove(storyId);
  }

  async queryStories(vector: readonly number[], topK: number): Promise<StoryVectorMatch[]> {
    const matches = await this.stories.query(vector, topK);

    return matches.map((match) => ({ id: match.id, score: match.score }));
  }
}

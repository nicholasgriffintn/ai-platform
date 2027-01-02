import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import type { StorySummary } from "@ngriffin_uk/polychat-schemas";
import {
  chunkArray,
  comparableHttpUrl,
  cosineSimilarity,
  truncateSingleLine,
} from "@ngriffin_uk/polychat-utility-core";
import { getErrorMessage } from "@ngriffin_uk/polychat-utility-server/errors";

import { MULTILINGUAL_EMBEDDING_MODEL } from "~/config/storage";
import { canEmbedTexts, embedTexts } from "~/infrastructure/providers/capabilities/embedding";
import {
  decideStory,
  findUmbrellaTerms,
  readArticleSignals,
  withSharedTopics,
  type StoryCandidate,
} from "~/modules/stories/domain/clustering";
import type { IEnv, IUser } from "~/types";

const logger = getLogger({ prefix: "stories/group" });
const EMBED_BATCH = 50;
const EMBED_CACHE_SECONDS = 24 * 60 * 60;
const STANDFIRST_CHARACTERS = 300;

export interface GroupableArticle {
  url: string;
  headline: string;
  standfirst: string;
  topic: string;
}

export async function groupArticlesByStory(
  env: IEnv,
  user: IUser,
  articles: readonly GroupableArticle[],
  known: ReadonlyMap<string, StorySummary>,
): Promise<Map<string, string>> {
  const keyed = [
    ...new Map(
      articles.flatMap((article) => {
        const key = comparableHttpUrl(article.url);

        return key ? [[key, article] as const] : [];
      }),
    ),
  ]
    .map(([key, article]) => ({
      key,
      topic: article.topic,
      headline: article.headline,
      standfirst: truncateSingleLine(article.standfirst, STANDFIRST_CHARACTERS),
    }))
    .sort((left, right) => Number(known.has(right.key)) - Number(known.has(left.key)));
  const stories = new Map(
    keyed.flatMap(({ key }) => {
      const story = known.get(key);

      return story ? [[key, story.id] as const] : [];
    }),
  );

  if (keyed.length < 2 || stories.size === keyed.length || !(await canEmbedTexts(env, user))) {
    return stories;
  }

  try {
    const vectors = (
      await Promise.all(
        chunkArray(keyed, EMBED_BATCH).map((batch) =>
          embedTexts({
            env,
            user,
            model: MULTILINGUAL_EMBEDDING_MODEL,
            input: batch.map(({ headline, standfirst }) => `${headline}. ${standfirst}`),
            cacheTtl: EMBED_CACHE_SECONDS,
          }),
        ),
      )
    ).flat();
    const signals = keyed.map(({ headline, standfirst }) =>
      readArticleSignals(headline, standfirst),
    );
    const umbrella = withSharedTopics(
      findUmbrellaTerms(signals),
      keyed.map(({ topic }) => topic),
    );
    const placed: Array<Pick<StoryCandidate, "storyId" | "signals"> & { vector: number[] }> = [];

    keyed.forEach(({ key }, index) => {
      const vector = vectors[index];
      const article = signals[index];

      if (!vector || !article) {
        return;
      }

      const existing = stories.get(key);
      const decision = existing
        ? null
        : decideStory(
            article,
            placed.map((entry) => ({
              storyId: entry.storyId,
              signals: entry.signals,
              score: cosineSimilarity(vector, entry.vector),
            })),
            umbrella,
          );
      const storyId = existing ?? (decision?.kind === "attach" ? decision.storyId : key);

      stories.set(key, storyId);
      placed.push({ storyId, signals: article, vector });
    });
  } catch (error) {
    logger.warn("Articles could not be grouped into stories", {
      error_message: getErrorMessage(error),
    });
  }

  return stories;
}

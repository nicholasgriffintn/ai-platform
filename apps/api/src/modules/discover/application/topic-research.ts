import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { DISCOVER_RESEARCH_METADATA_KEY } from "@ngriffin_uk/polychat-schemas";
import { interleaveBy, sha256Hex } from "@ngriffin_uk/polychat-utility-core";
import { getErrorMessage } from "@ngriffin_uk/polychat-utility-server/errors";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import { discoverTopicKey } from "~/modules/discover/domain/edition";
import type { DiscoverTaste } from "~/modules/discover/domain/feedback";
import {
  isJudgedDiscoverResult,
  isResearchNoise,
  keepPositiveDiscoverResults,
  mergeResearchDocument,
  rankRelevantDiscoverResults,
  selectDiscoverTopicResults,
  tidySearchSnippet,
  type DiscoverResearchResult,
} from "~/modules/discover/domain/research";
import { readKnowledgeText } from "~/modules/knowledge/application/intake/body";
import { findTopicArticles } from "~/modules/knowledge/application/syncs/topics";
import { dedupeArticleCandidates } from "~/modules/knowledge/domain/item";
import { SourceRepository } from "~/modules/sources/infrastructure/SourceRepository";

import { readDiscoverArticles } from "./articles";
import { judgeDiscoverResults } from "./relevance";
import { writeDiscoverDocument } from "./signal-documents";
import { markDiscoverResultTones } from "./tone";

const logger = getLogger({ prefix: "discover/research" });
const RESEARCH_RESULT_LIMIT = 8;
const ENOUGH_RESULTS = 4;
const SEARCH_RESULT_LIMIT = 10;
const NEWS_LANGUAGE = "en";

export interface DiscoverTopicResearch {
  topic: string;
  subject: string;
  reader: readonly string[];
  taste: DiscoverTaste;
  date: string;
  country: string | null;
  positiveNews: boolean;
  days: number;
  searches: readonly string[];
  candidates?: readonly DiscoverResearchResult[];
}

async function researchSourceId(userId: number, topic: string): Promise<string> {
  return `discover_research_${(await sha256Hex(`${userId}:${discoverTopicKey(topic)}`)).slice(0, 24)}`;
}

async function searchTopic(
  context: ServiceContext,
  { topic, searches, days, country, candidates = [] }: DiscoverTopicResearch,
): Promise<DiscoverResearchResult[]> {
  const outcomes = await Promise.allSettled(
    searches.map((query) =>
      findTopicArticles(
        context,
        { userId: context.requireUser().id, projectId: null },
        { kind: "news", query, days, country, language: NEWS_LANGUAGE, limit: SEARCH_RESULT_LIMIT },
      ),
    ),
  );
  const found = outcomes.flatMap((outcome, search) =>
    outcome.status === "fulfilled" ? outcome.value.map((result) => ({ search, result })) : [],
  );
  const failure = outcomes.find((outcome) => outcome.status === "rejected");

  if (failure) {
    if (found.length === 0 && candidates.length === 0) {
      throw failure.reason;
    }

    logger.warn("Part of a Discover topic could not be searched", {
      topic,
      error_message: getErrorMessage(failure.reason),
    });
  }

  return dedupeArticleCandidates(
    interleaveBy(found, ({ search }) => search).map(({ result }) => result),
  )
    .filter((result) => !isResearchNoise(result))
    .map(tidySearchSnippet);
}

async function findTopicResults(
  context: ServiceContext,
  research: DiscoverTopicResearch,
): Promise<DiscoverResearchResult[]> {
  const { topic, searches, subject, reader, taste, positiveNews, candidates = [] } = research;
  const judge = async (results: readonly DiscoverResearchResult[]) => {
    const judged = await judgeDiscoverResults(context, results, { subject, reader, taste });

    return positiveNews
      ? keepPositiveDiscoverResults(
          await markDiscoverResultTones(context, rankRelevantDiscoverResults(judged)),
        )
      : judged;
  };

  const offered = await judge(candidates);
  const needsSearch =
    searches.length > 0 && rankRelevantDiscoverResults(offered).length < ENOUGH_RESULTS;
  const found = needsSearch
    ? dedupeArticleCandidates([...offered, ...(await judge(await searchTopic(context, research)))])
    : offered;
  const searchedAsWritten = needsSearch && searches.every((search) => search === topic);
  const kept = selectDiscoverTopicResults(found, {
    limit: RESEARCH_RESULT_LIMIT,
    matchTopic: searchedAsWritten ? topic : null,
  });

  logger.info("Chose stories for a Discover topic", {
    topic,
    searched: needsSearch,
    found: found.length,
    judged: found.filter(isJudgedDiscoverResult).length,
    kept: kept.length,
  });

  return kept;
}

export async function researchDiscoverTopic(
  context: ServiceContext,
  notebookId: string,
  research: DiscoverTopicResearch,
): Promise<boolean> {
  const { topic, date, days } = research;
  const sourceId = await researchSourceId(context.requireUser().id, topic);
  const attemptedAt = new Date().toISOString();
  const document = {
    id: sourceId,
    origin: "research",
    kind: "text",
    title: `Research: ${topic}`.slice(0, 200),
    provider: "web",
  } as const;

  try {
    const results = await readDiscoverArticles(context, notebookId, {
      topic,
      date,
      results: await findTopicResults(context, research),
    });
    const existing = await context.repositories.get(SourceRepository).getSource(sourceId);

    await writeDiscoverDocument(context, notebookId, {
      ...document,
      content: mergeResearchDocument(existing ? await readKnowledgeText(context, existing) : "", {
        date,
        results,
      }),
      metadata: {
        [DISCOVER_RESEARCH_METADATA_KEY]: topic,
        attemptedAt,
        ...(results.length > 0
          ? { readAt: attemptedAt, error: null, items: results }
          : { error: `No news on this in the last ${days} days` }),
      },
    });

    return results.length > 0;
  } catch (error) {
    const message = getErrorMessage(error, "This topic could not be researched");

    logger.warn("A Discover topic could not be researched", { topic, error_message: message });
    await writeDiscoverDocument(context, notebookId, {
      ...document,
      content: undefined,
      metadata: {
        [DISCOVER_RESEARCH_METADATA_KEY]: topic,
        attemptedAt,
        error: message.slice(0, 200),
      },
    }).catch((writeError: unknown) => {
      logger.warn("A Discover research error could not be recorded", {
        topic,
        error_message: getErrorMessage(writeError),
      });
    });

    return false;
  }
}

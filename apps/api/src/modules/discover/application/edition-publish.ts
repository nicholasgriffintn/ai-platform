import type { ComposeDiscoverEditionInput } from "@ngriffin_uk/polychat-schemas";
import { generateId } from "@ngriffin_uk/polychat-utility-core";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import { attachDiscoverArticles } from "~/modules/discover/domain/articles";
import { buildDiscoverEdition } from "~/modules/discover/domain/edition";
import { buildDiscoverFeedGroups, splitDiscoverSignalFeeds } from "~/modules/discover/domain/feed";
import {
  DISCOVER_HEADLINES_TOPIC,
  selectCurrentResearch,
} from "~/modules/discover/domain/research";
import { keepUsedDiscoverDocuments } from "~/modules/discover/domain/signal-selection";
import { foldDiscoverStoryCards, listGroupableCards } from "~/modules/discover/domain/story-cards";
import { isSundayEdition } from "~/modules/discover/domain/week";
import { groupArticlesByStory } from "~/modules/stories/application/group";
import { listStoriesByUrl } from "~/modules/stories/application/read-models";

import { listDiscoverArticleSources } from "./articles";
import { readDiscoverEditionBasis } from "./context";
import { queueDiscoverCurrent } from "./current";
import { saveDiscoverEdition } from "./editions";
import { resolveDiscoverSignals } from "./gather";
import { queueDiscoverEditionWork } from "./listen";
import { listDiscoverDocuments } from "./notebook";
import { readDiscoverRoutine } from "./settings";

export interface PublishedDiscoverEdition {
  editionId: string;
  date: string;
  cards: number;
}

export async function publishDiscoverEdition(
  context: ServiceContext,
  draft: ComposeDiscoverEditionInput,
): Promise<PublishedDiscoverEdition> {
  const user = context.requireUser();
  const [basis, documents, articleSources, routine] = await Promise.all([
    readDiscoverEditionBasis(context),
    listDiscoverDocuments(context, user.id),
    listDiscoverArticleSources(context),
    readDiscoverRoutine(context),
  ]);
  const { selected } = await resolveDiscoverSignals(context, routine);
  const usedSignals = keepUsedDiscoverDocuments(documents.signals, {
    selected,
    excludedProviders: routine.excludedProviders,
    positiveNews: routine.positiveNews,
  });
  const { browsed, shared } = splitDiscoverSignalFeeds(usedSignals);
  const edition = buildDiscoverEdition({
    draft,
    date: basis.date,
    timezone: basis.timezone,
    generatedAt: new Date().toISOString(),
    hiddenTopics: basis.hiddenTopics,
    followedTopics: basis.followedTopics,
    curate: basis.curate,
    resurfaceHrefs: basis.resurfaceHrefs,
    seenLinks: [...basis.seenLinks, ...browsed.flatMap((document) => document.items)],
    shownSuggestions: basis.shownSuggestions,
    feed: buildDiscoverFeedGroups({
      research: selectCurrentResearch(documents.research, {
        today: basis.date,
        hiddenTopics: basis.hiddenTopics,
        positiveNews: routine.positiveNews,
      }),
      signals: shared.map((document) => ({ title: document.title, items: document.items })),
      headlinesTopic: DISCOVER_HEADLINES_TOPIC,
      followedTopics: basis.followedTopics,
      curate: basis.curate,
      interestOrder: draft.interests.map((interest) => interest.topic),
      preferences: basis.feedPreferences,
    }),
    createId: generateId,
  });
  const articles = listGroupableCards(edition.cards);
  const stories = await listStoriesByUrl(
    context.env,
    articles.map((article) => article.url),
  );
  const cards = foldDiscoverStoryCards(
    attachDiscoverArticles(edition.cards, articleSources),
    stories,
    await groupArticlesByStory(context.env, user, articles, stories),
  );
  const saved = await saveDiscoverEdition(context, user.id, {
    ...edition,
    cards,
    edition: basis.edition,
    runId: context.executionRunId,
    signals: {
      read: [
        ...new Set(
          usedSignals
            .filter((document) => document.readAt && !document.error)
            .map((document) => document.providerId),
        ),
      ],
      stale: [
        ...new Set(
          usedSignals.filter((document) => document.error).map((document) => document.providerId),
        ),
      ],
    },
  });
  const morning = basis.edition === "morning";
  const episode = morning && basis.watchedLatestEpisode && basis.preferences.episode !== "off";

  await queueDiscoverEditionWork(context, saved, {
    covers: cards.some((card) => card.kind === "topic"),
    research: episode ? ["episode"] : [],
    links: basis.follows.length > 0 && cards.some((card) => card.kind === "read"),
    yourWeek: morning && basis.preferences.listen && isSundayEdition(edition.date),
    tidy: edition.date,
  });
  await queueDiscoverCurrent(context);

  return { editionId: saved.id, date: edition.date, cards: cards.length };
}

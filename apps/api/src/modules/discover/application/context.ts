import type {
  DiscoverEditionTime,
  DiscoverFollow,
  DiscoverSettings,
} from "@ngriffin_uk/polychat-schemas";
import {
  describeZonedInstant,
  partOfDay,
  readStringField,
  truncateText,
} from "@ngriffin_uk/polychat-utility-core";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import { getUserSettings } from "~/modules/auth/application/user";
import { ConversationRepository } from "~/modules/conversations/infrastructure/ConversationRepository";
import type {
  DiscoverContextSnapshot,
  DiscoverResearchContext,
  DiscoverSignalContext,
} from "~/modules/discover/domain/context";
import { resolveDiscoverDay } from "~/modules/discover/domain/day";
import {
  deviceActivityContextNote,
  deviceActivityGroup,
} from "~/modules/discover/domain/device-activity";
import {
  describeDiscoverCard,
  discoverEditionTimeAt,
  discoverTopicKey,
  listEditionLinks,
  listEditionSuggestions,
  type DiscoverSuggestionCard,
} from "~/modules/discover/domain/edition";
import {
  summariseDiscoverFeedPreferences,
  type DiscoverFeedPreferences,
} from "~/modules/discover/domain/feed-weights";
import { summariseDiscoverFeedback } from "~/modules/discover/domain/feedback";
import { isDiscoverSignalCurrent } from "~/modules/discover/domain/freshness";
import type { DiscoverLink } from "~/modules/discover/domain/links";
import { isActiveDiscoverReader } from "~/modules/discover/domain/listen";
import { describeResearchResult, selectCurrentResearch } from "~/modules/discover/domain/research";
import {
  findDiscoverSignal,
  isDiscoverJudgedSignal,
} from "~/modules/discover/domain/signal-catalogue";
import { condenseSignalLines } from "~/modules/discover/domain/signal-document";
import { selectRecentChatTitles } from "~/modules/discover/domain/signals";
import { listEditionStoryIds } from "~/modules/discover/domain/story-cards";
import { collectParkedSince, describeRunningStory } from "~/modules/discover/domain/wind-down";
import { describeMemoryDocument } from "~/modules/memory-documents/domain/details";
import { MemoryDocumentRepository } from "~/modules/memory-documents/infrastructure/MemoryDocumentRepository";
import { loadPolyAgenda } from "~/modules/poly/application/read-agenda";
import { listStoriesByUrl } from "~/modules/stories/application/read-models";

import { readDiscoverDayProfile } from "./day-profile";
import { listRecentDiscoverEditions } from "./editions";
import { wasLatestEpisodeWatched } from "./episodes";
import { listDiscoverFeedback } from "./feedback";
import { listDiscoverFollows } from "./follows";
import { ensureDiscoverGathered } from "./gather";
import { readDiscoverHealthSummary } from "./health";
import type { DiscoverDocuments } from "./notebook";
import { loadResurfaceCandidates } from "./resurface";
import { readDiscoverRoutine } from "./settings";
import { listRecentWindDowns } from "./wind-down-history";

const RECENT_EDITION_COUNT = 7;
const SUGGESTION_EDITION_COUNT = 14;
const CHAT_SCAN_LIMIT = 80;
const CHAT_TITLE_LIMIT = 40;
const CHAT_MAX_AGE_DAYS = 30;
const MEMORY_SUMMARY_LIMIT = 2_000;
const WAITING_LIMIT = 3;

function selectChatTitles(
  rows: readonly Record<string, unknown>[],
  now: number,
  maxAgeDays = CHAT_MAX_AGE_DAYS,
): string[] {
  return selectRecentChatTitles(
    rows.map((row) => ({
      title: readStringField(row, "title") ?? "",
      type: readStringField(row, "type") ?? "",
      updatedAt: readStringField(row, "updated_at") || (readStringField(row, "created_at") ?? ""),
    })),
    { now, maxAgeDays, limit: CHAT_TITLE_LIMIT },
  );
}

export async function readMemorySummary(
  context: ServiceContext,
  userId: number,
): Promise<string | null> {
  const settings = await getUserSettings(context.repositories, userId);

  if (!settings?.memories_save_enabled && !settings?.memories_chat_history_enabled) {
    return null;
  }

  const documents = await context.repositories
    .get(MemoryDocumentRepository)
    .listDocuments({ scopeType: "personal", scopeId: String(userId) });

  return documents.length > 0
    ? truncateText(
        documents
          .map((document) => `- ${document.name}: ${describeMemoryDocument(document)}`)
          .join("\n"),
        MEMORY_SUMMARY_LIMIT,
      )
    : null;
}

export async function listRecentDiscoverChatTitles(
  context: ServiceContext,
  userId: number,
  now: number,
  maxAgeDays = CHAT_MAX_AGE_DAYS,
): Promise<string[]> {
  const conversations = await context.repositories
    .get(ConversationRepository)
    .listUserConversations(userId, { limit: CHAT_SCAN_LIMIT, teammateThreads: "exclude" });

  return selectChatTitles(conversations.data, now, maxAgeDays);
}

export interface DiscoverEditionBasis {
  follows: DiscoverFollow[];
  activeReader: boolean;
  watchedLatestEpisode: boolean;
  installationId: string | null;
  preferences: Pick<DiscoverSettings, "listen" | "episode">;
  date: string;
  timezone: string;
  hiddenTopics: Set<string>;
  followedTopics: Set<string>;
  curate: string;
  resurfaceHrefs: Set<string>;
  edition: DiscoverEditionTime;
  seenLinks: DiscoverLink[];
  shownSuggestions: DiscoverSuggestionCard[];
  feedPreferences: DiscoverFeedPreferences;
}

async function loadDiscoverBasis(context: ServiceContext, now: Date) {
  const user = context.requireUser();
  const settings = await readDiscoverRoutine(context);
  const timezone = settings.timezone ?? "UTC";
  const zoned = describeZonedInstant(now, timezone);
  const [feedback, editions, follows, dayProfile] = await Promise.all([
    listDiscoverFeedback(context, user.id),
    listRecentDiscoverEditions(context, user.id, SUGGESTION_EDITION_COUNT),
    listDiscoverFollows(context, user.id),
    readDiscoverDayProfile(context),
  ]);
  const edition = discoverEditionTimeAt(Number.parseInt(zoned.time.slice(0, 2), 10));
  const earlierEditions = editions
    .filter(
      (recent) =>
        recent.content.date !== zoned.date || (recent.content.edition ?? "morning") !== edition,
    )
    .map((recent) => recent.content);

  return {
    user,
    settings,
    timezone,
    zoned,
    edition,
    feedback: {
      ...summariseDiscoverFeedback(feedback),
      hiddenTopics: [
        ...new Set([
          ...summariseDiscoverFeedback(feedback).hiddenTopics,
          ...dayProfile.mutedTopics,
        ]),
      ],
    },
    feedbackEntries: feedback,
    recentEditions: earlierEditions.slice(0, RECENT_EDITION_COUNT),
    shownSuggestions: listEditionSuggestions(earlierEditions),
    follows,
    dayProfile,
  };
}

export async function readDiscoverEditionBasis(
  context: ServiceContext,
  now = new Date(),
): Promise<DiscoverEditionBasis> {
  const basis = await loadDiscoverBasis(context, now);
  const [watchedLatestEpisode, resurface] = await Promise.all([
    wasLatestEpisodeWatched(context, basis.user.id),
    loadResurfaceCandidates(context, {
      userId: basis.user.id,
      follows: basis.follows,
      feedback: basis.feedbackEntries,
      storyIds: listEditionStoryIds(basis.recentEditions),
      now: now.getTime(),
    }),
  ]);

  return {
    follows: basis.follows,
    watchedLatestEpisode,
    installationId: basis.settings.installationId,
    preferences: { listen: basis.settings.listen, episode: basis.settings.episode },
    activeReader: isActiveDiscoverReader(
      basis.feedbackEntries,
      basis.recentEditions.length > 0,
      now.getTime(),
    ),
    date: basis.zoned.date,
    timezone: basis.timezone,
    hiddenTopics: new Set(basis.feedback.hiddenTopics.map(discoverTopicKey)),
    followedTopics: new Set(
      [...basis.dayProfile.topics, ...basis.follows.map((follow) => follow.topic)].map(
        discoverTopicKey,
      ),
    ),
    curate: basis.settings.curate,
    resurfaceHrefs: new Set(resurface.map((item) => item.href)),
    edition: basis.edition,
    seenLinks: listEditionLinks(basis.recentEditions),
    shownSuggestions: basis.shownSuggestions,
    feedPreferences: summariseDiscoverFeedPreferences(basis.feedbackEntries),
  };
}

function describeDocuments(
  documents: DiscoverDocuments,
  now: number,
  research: { today: string; hiddenTopics: ReadonlySet<string>; positiveNews: boolean },
): {
  signals: DiscoverSignalContext[];
  research: DiscoverResearchContext[];
} {
  return {
    signals: documents.signals
      .filter((document) => isDiscoverSignalCurrent(document.readAt, now))
      .map((document) => ({
        title: document.title,
        group:
          findDiscoverSignal(document.signalId)?.group ??
          deviceActivityGroup(document.providerId) ??
          "signal",
        readAt: document.readAt,
        error: document.error,
        lines: condenseSignalLines(
          isDiscoverJudgedSignal(document.signalId)
            ? document.items.map(describeResearchResult)
            : document.lines,
        ),
        note: deviceActivityContextNote(document.providerId),
      })),
    research: selectCurrentResearch(documents.research, research),
  };
}

export async function buildDiscoverContextSnapshot(
  context: ServiceContext,
  now = new Date(),
): Promise<DiscoverContextSnapshot> {
  const basis = await loadDiscoverBasis(context, now);
  const userId = basis.user.id;
  const documents = describeDocuments(await ensureDiscoverGathered(context, now), now.getTime(), {
    today: basis.zoned.date,
    hiddenTopics: new Set(basis.feedback.hiddenTopics.map(discoverTopicKey)),
    positiveNews: basis.settings.positiveNews,
  });
  const [conversations, memorySummary, agenda, resurface, health, windDowns] = await Promise.all([
    context.repositories
      .get(ConversationRepository)
      .listUserConversations(userId, { limit: CHAT_SCAN_LIMIT, teammateThreads: "exclude" }),
    readMemorySummary(context, userId),
    loadPolyAgenda(context.repositories, userId),
    loadResurfaceCandidates(context, {
      userId,
      follows: basis.follows,
      feedback: basis.feedbackEntries,
      storyIds: listEditionStoryIds(basis.recentEditions),
      now: now.getTime(),
    }),
    readDiscoverHealthSummary(context, userId, basis.zoned.date),
    listRecentWindDowns(context, userId),
  ]);
  const stories = await listStoriesByUrl(
    context.env,
    documents.research.flatMap((research) => research.results.map((result) => result.url)),
  );

  return {
    date: basis.zoned.date,
    weekday: basis.zoned.weekday,
    partOfDay: partOfDay(Number.parseInt(basis.zoned.time.slice(0, 2), 10)),
    timezone: basis.timezone,
    positiveNews: basis.settings.positiveNews,
    curate: basis.settings.curate,
    followedTopics: [
      ...new Set([...basis.dayProfile.topics, ...basis.follows.map((follow) => follow.topic)]),
    ],
    day: resolveDiscoverDay(basis.dayProfile, now),
    chatTitles: selectChatTitles(conversations.data, now.getTime()),
    memorySummary,
    feedback: basis.feedback,
    recentCardTitles: basis.recentEditions.flatMap((edition) =>
      edition.cards.map(describeDiscoverCard),
    ),
    shownSuggestions: [...new Set(basis.shownSuggestions.map(describeDiscoverCard))],
    waitingOnYou: agenda.needs_you.slice(0, WAITING_LIMIT).map((item) => ({
      title: item.title,
      href: `/chat/${encodeURIComponent(item.conversation_id)}`,
    })),
    resurface,
    health,
    signals: documents.signals,
    research: documents.research,
    stories,
    parked: collectParkedSince(windDowns, basis.recentEditions[0]?.generatedAt ?? null),
    story: describeRunningStory(windDowns),
  };
}

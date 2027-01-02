import {
  DISCOVER_EDITION_VERSION,
  DISCOVER_MAX_EDITION_CARDS,
  type ComposeDiscoverEditionInput,
  type DiscoverCard,
  type DiscoverCardDraft,
  type DiscoverEditionContent,
  type DiscoverEditionTime,
} from "@ngriffin_uk/polychat-schemas";
import {
  headlineTerms,
  isSameStory,
  normaliseComparableText,
} from "@ngriffin_uk/polychat-utility-core";

import { isDiscoverCardCurrent } from "./expiry";
import { fillDiscoverFeed, type DiscoverFeedGroup } from "./feed";
import { claimUnseenLink, collectSeenLinks, type DiscoverLink } from "./links";

const DISCOVER_EDITION_FEED_LIMIT = 48;

type AnyDiscoverCard = DiscoverCard | DiscoverCardDraft;
type DiscoverSuggestionKind = "event" | "action" | "check_in" | "resurface";
export type DiscoverSuggestionCard = Extract<DiscoverCard, { kind: DiscoverSuggestionKind }>;

export interface BuildDiscoverEditionInput {
  draft: ComposeDiscoverEditionInput;
  date: string;
  timezone: string;
  generatedAt: string;
  hiddenTopics: ReadonlySet<string>;
  followedTopics: ReadonlySet<string>;
  curate: string;
  resurfaceHrefs: ReadonlySet<string>;
  seenLinks: readonly DiscoverLink[];
  shownSuggestions: readonly DiscoverSuggestionCard[];
  feed: readonly DiscoverFeedGroup[];
  createId: () => string;
}

export function discoverTopicKey(topic: string): string {
  return normaliseComparableText(topic);
}

export function discoverEditionGroupId(
  date: string,
  edition: DiscoverEditionTime = "morning",
): string {
  return edition === "evening" ? `discover:${date}:evening` : `discover:${date}`;
}

export function readDiscoverEditionGroupId(
  groupId: string,
): { date: string; edition: DiscoverEditionTime } | null {
  const match = /^discover:(\d{4}-\d{2}-\d{2})(:evening)?$/u.exec(groupId);

  return match?.[1] ? { date: match[1], edition: match[2] ? "evening" : "morning" } : null;
}

export function discoverEditionTimeAt(hour: number): DiscoverEditionTime {
  return hour >= 15 ? "evening" : "morning";
}

export function carriedDiscoverMedia(
  previous: DiscoverEditionContent | undefined,
  morning: DiscoverEditionContent | undefined,
): Pick<DiscoverEditionContent, "episodeId" | "listenSourceId" | "weekSourceId"> {
  return {
    episodeId: previous?.episodeId ?? morning?.episodeId,
    listenSourceId: morning ? (previous?.listenSourceId ?? morning.listenSourceId) : undefined,
    weekSourceId: previous?.weekSourceId ?? morning?.weekSourceId,
  };
}

function cardTopic(card: DiscoverCardDraft): string | null {
  return "topic" in card ? card.topic : null;
}

export function discoverCardUrl(card: AnyDiscoverCard): string | null {
  return "url" in card && typeof card.url === "string" ? card.url : null;
}

function discoverCardLink(card: AnyDiscoverCard): DiscoverLink | null {
  const url = discoverCardUrl(card);

  return url ? { url, title: "title" in card ? card.title : "" } : null;
}

function isHidden(topic: string | null, hiddenTopics: ReadonlySet<string>): boolean {
  return topic !== null && hiddenTopics.has(discoverTopicKey(topic));
}

function wasAskedFor(topic: string | null, input: BuildDiscoverEditionInput): boolean {
  if (topic === null) {
    return false;
  }

  const key = discoverTopicKey(topic);

  return input.followedTopics.has(key) || normaliseComparableText(input.curate).includes(key);
}

function isWithheld(
  item: { sensitive: boolean },
  topic: string | null,
  input: BuildDiscoverEditionInput,
): boolean {
  return item.sensitive && !wasAskedFor(topic, input);
}

export function listEditionSuggestions(
  editions: readonly DiscoverEditionContent[],
): DiscoverSuggestionCard[] {
  return editions.flatMap((edition) =>
    edition.cards.filter(
      (card): card is DiscoverSuggestionCard =>
        card.kind === "event" ||
        card.kind === "action" ||
        card.kind === "check_in" ||
        card.kind === "resurface",
    ),
  );
}

function isRepeatedSuggestion(
  card: DiscoverCardDraft,
  shown: readonly DiscoverSuggestionCard[],
  today: string,
): boolean {
  const text = describeDiscoverCard(card);
  const matches = (previous: DiscoverSuggestionCard) =>
    normaliseComparableText(describeDiscoverCard(previous)) === normaliseComparableText(text);

  switch (card.kind) {
    case "event":
      return (
        card.endsOn !== today &&
        shown.some(
          (previous) =>
            previous.kind === "event" && previous.endsOn === card.endsOn && matches(previous),
        )
      );
    case "resurface":
      return shown.some((previous) => previous.kind === "resurface" && previous.href === card.href);
    case "action":
    case "check_in": {
      const terms = headlineTerms(text);

      return shown.some(
        (previous) =>
          previous.kind === card.kind &&
          (matches(previous) || isSameStory(terms, headlineTerms(describeDiscoverCard(previous)))),
      );
    }

    default:
      return false;
  }
}

export function buildDiscoverEdition(input: BuildDiscoverEditionInput): DiscoverEditionContent {
  const seen = collectSeenLinks(input.seenLinks);
  const cards: DiscoverCard[] = [];

  for (const drafted of input.draft.cards) {
    const card =
      drafted.kind === "event" ? { ...drafted, endsOn: drafted.endsOn ?? input.date } : drafted;

    if (isHidden(cardTopic(card), input.hiddenTopics) || isWithheld(card, cardTopic(card), input)) {
      continue;
    }

    if (card.kind === "resurface" && !input.resurfaceHrefs.has(card.href)) {
      continue;
    }

    if (
      !isDiscoverCardCurrent(card, input, new Date(input.generatedAt)) ||
      isRepeatedSuggestion(card, input.shownSuggestions, input.date)
    ) {
      continue;
    }

    const link = discoverCardLink(card);

    if (link && !claimUnseenLink(seen, link)) {
      continue;
    }

    cards.push({ ...card, id: input.createId() });
  }

  const withheldTopics = new Set(
    input.draft.interests
      .filter((interest) => isWithheld(interest, interest.topic, input))
      .map((interest) => discoverTopicKey(interest.topic)),
  );

  cards.push(
    ...fillDiscoverFeed({
      groups: input.feed,
      seen,
      skipTopics: new Set([...input.hiddenTopics, ...withheldTopics]),
      limit: Math.min(DISCOVER_EDITION_FEED_LIMIT, DISCOVER_MAX_EDITION_CARDS - cards.length),
      createId: input.createId,
    }),
  );

  return {
    version: DISCOVER_EDITION_VERSION,
    date: input.date,
    timezone: input.timezone,
    greeting: input.draft.greeting,
    interests: input.draft.interests.filter(
      (interest) =>
        !isHidden(interest.topic, input.hiddenTopics) &&
        !isWithheld(interest, interest.topic, input),
    ),
    brief: input.draft.brief,
    cards,
    generatedAt: input.generatedAt,
  };
}

export function listEditionLinks(editions: readonly DiscoverEditionContent[]): DiscoverLink[] {
  return editions.flatMap((edition) =>
    edition.cards.flatMap((card) => {
      const link = discoverCardLink(card);

      return link ? [link] : [];
    }),
  );
}

export function describeDiscoverCard(card: AnyDiscoverCard): string {
  return card.kind === "check_in" ? card.question : card.title;
}

export function findDiscoverCard<TKind extends DiscoverCard["kind"]>(
  cards: readonly DiscoverCard[],
  cardId: string,
  kind: TKind,
): Extract<DiscoverCard, { kind: TKind }> | null {
  return (
    cards.find(
      (card): card is Extract<DiscoverCard, { kind: TKind }> =>
        card.id === cardId && card.kind === kind,
    ) ?? null
  );
}

export function discoverCardTopic(card: DiscoverCard): string | null {
  return "topic" in card ? card.topic : null;
}

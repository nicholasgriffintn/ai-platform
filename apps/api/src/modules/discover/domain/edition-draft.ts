import {
  discoverCardDraftSchema,
  type DiscoverBriefLine,
  type DiscoverCardDraft,
  type DiscoverEditionExtras,
  type DiscoverEditionOpening,
  type DiscoverEditionStories,
} from "@ngriffin_uk/polychat-schemas";
import {
  comparableHttpUrl,
  normaliseComparableText,
  readUrlHost,
  truncateSingleLine,
} from "@ngriffin_uk/polychat-utility-core";

import {
  describeDiscoverDay,
  describeDiscoverReader,
  type DiscoverContextSnapshot,
  type DiscoverResearchContext,
} from "./context";
import { describeDiscoverCard } from "./edition";

const MIN_EVIDENCE_CHARACTERS = 8;
const ON_THIS_DAY_CHARACTERS = 200;

type ExtraCardDraft = DiscoverEditionExtras["cards"][number];

interface Anniversary {
  year: number | null;
  text: string;
  url: string | null;
}

function chooseReadCards(
  picks: DiscoverEditionStories["reads"],
  research: readonly DiscoverResearchContext[],
): DiscoverCardDraft[] {
  const pages = new Map(
    research.flatMap(({ results }) =>
      results.map((result) => [comparableHttpUrl(result.url), result] as const),
    ),
  );

  return picks.flatMap(({ url, ...pick }) => {
    const page = pages.get(comparableHttpUrl(url));

    if (!page) {
      return [];
    }

    const card = discoverCardDraftSchema.safeParse({
      ...pick,
      kind: "read",
      url: page.url,
      title: truncateSingleLine(page.title, 160),
      source: truncateSingleLine(page.source || readUrlHost(page.url), 80),
      summary: truncateSingleLine(page.snippet || page.title, 400),
    });

    return card.success ? [card.data] : [];
  });
}

export function chooseDiscoverStoryCards(
  stories: Pick<DiscoverEditionStories, "reads" | "angles">,
  research: readonly DiscoverResearchContext[],
): DiscoverCardDraft[] {
  const reads = chooseReadCards(stories.reads, research);
  const covered = new Set(
    reads.flatMap((card) => ("topic" in card ? [normaliseComparableText(card.topic)] : [])),
  );

  return [
    ...reads,
    ...stories.angles.filter((card) => !covered.has(normaliseComparableText(card.topic))),
  ];
}

function listEvidence(card: ExtraCardDraft, snapshot: DiscoverContextSnapshot): readonly string[] {
  switch (card.kind) {
    case "inbox":
      return snapshot.signals
        .filter((signal) => signal.group === "mail")
        .flatMap((signal) => signal.lines);
    case "event":
      return [...snapshot.signals.flatMap((signal) => signal.lines), ...snapshot.parked];
    case "watch":
    case "listen":
      return snapshot.signals
        .flatMap((signal) => signal.lines)
        .filter((line) => line.includes(card.url));
    case "resurface":
      return snapshot.resurface
        .filter((item) => item.href === card.href)
        .map((item) => `${item.title}: ${item.detail} (${item.href})`);
    case "action":
    case "check_in":
      return [...describeDiscoverReader(snapshot), ...describeDiscoverDay(snapshot)];
    case "wind_down":
      return [];
  }
}

function isGrounded(card: ExtraCardDraft, snapshot: DiscoverContextSnapshot): boolean {
  if (card.kind === "wind_down") {
    return snapshot.partOfDay === "evening";
  }

  const evidence = normaliseComparableText(card.evidence);

  return (
    evidence.length >= MIN_EVIDENCE_CHARACTERS &&
    listEvidence(card, snapshot).some((line) => normaliseComparableText(line).includes(evidence))
  );
}

export function keepGroundedDiscoverCards(
  cards: readonly ExtraCardDraft[],
  snapshot: DiscoverContextSnapshot,
): DiscoverCardDraft[] {
  return cards
    .filter((card) => isGrounded(card, snapshot))
    .map(({ evidence: _evidence, ...card }) => card);
}

export function describeDiscoverDraftCard(card: DiscoverCardDraft): string {
  const link = "url" in card ? card.url : "href" in card ? card.href : undefined;

  return [
    describeDiscoverCard(card),
    "summary" in card ? `: ${card.summary}` : "",
    link ? ` (${link})` : "",
  ].join("");
}

export function describeDiscoverAnniversary({ year, text }: Anniversary): string {
  return truncateSingleLine(year === null ? text : `${year}: ${text}`, ON_THIS_DAY_CHARACTERS);
}

export function completeDiscoverBrief(
  opening: DiscoverEditionOpening,
  anniversaries: readonly Anniversary[],
  material: string,
): DiscoverBriefLine[] {
  const chosen = anniversaries.find(
    (event) => event.url !== null && event.url === opening.onThisDayUrl,
  );

  return [
    ...opening.brief.map(({ href, ...line }) =>
      href && material.includes(`(${href})`) ? { ...line, href } : line,
    ),
    ...(chosen?.url
      ? [
          {
            kind: "on_this_day" as const,
            label: "On this day",
            text: describeDiscoverAnniversary(chosen),
            href: chosen.url,
          },
        ]
      : []),
  ];
}

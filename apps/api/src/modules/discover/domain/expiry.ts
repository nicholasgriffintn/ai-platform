import {
  DISCOVER_LIVE_CARD_KINDS,
  type DiscoverCard,
  type DiscoverCardDraft,
  type DiscoverEditionContent,
} from "@ngriffin_uk/polychat-schemas";
import { shiftCalendarDate, zonedTimeToInstant } from "@ngriffin_uk/polychat-utility-core";

const UNDATED_CARD_LIFETIME_MS = 36 * 60 * 60 * 1000;

function eventEndsAt(endsOn: string, endTime: string | undefined, timezone: string): number {
  if (!endTime) {
    return zonedTimeToInstant(shiftCalendarDate(endsOn, 1), 0, timezone).getTime();
  }

  const [hour = 0, minute = 0] = endTime.split(":").map(Number);

  return zonedTimeToInstant(endsOn, hour, timezone).getTime() + minute * 60_000;
}

function isEditionFresh(generatedAt: string, now: Date): boolean {
  return now.getTime() - Date.parse(generatedAt) < UNDATED_CARD_LIFETIME_MS;
}

export function isDiscoverCardCurrent(
  card: DiscoverCard | DiscoverCardDraft,
  edition: Pick<DiscoverEditionContent, "generatedAt" | "timezone">,
  now: Date,
): boolean {
  if (DISCOVER_LIVE_CARD_KINDS.includes(card.kind)) {
    return true;
  }

  return card.kind === "event" && card.endsOn
    ? eventEndsAt(card.endsOn, card.endTime, edition.timezone) > now.getTime()
    : isEditionFresh(edition.generatedAt, now);
}

export function withoutExpiredDiscoverItems(
  edition: DiscoverEditionContent,
  now: Date,
): DiscoverEditionContent {
  return {
    ...edition,
    brief: isEditionFresh(edition.generatedAt, now) ? edition.brief : [],
    cards: edition.cards.filter((card) => isDiscoverCardCurrent(card, edition, now)),
  };
}

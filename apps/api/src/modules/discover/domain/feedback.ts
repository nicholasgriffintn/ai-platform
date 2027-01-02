import type { DiscoverFeedbackSignal } from "@ngriffin_uk/polychat-schemas";
import { sortCopy } from "@ngriffin_uk/polychat-utility-core";

import { discoverTopicKey } from "./edition";

export interface DiscoverFeedbackEntry {
  editionId: string;
  cardId: string;
  signal: DiscoverFeedbackSignal;
  topic: string | null;
  title: string;
  url: string | null;
  createdAt: string;
}

export interface DiscoverFeedbackSummary {
  moreTopics: string[];
  lessTopics: string[];
  hiddenTopics: string[];
  savedTopics: string[];
  saved: Array<{ title: string; url: string | null }>;
}

export const DISCOVER_TASTE_LIMIT = 12;
const PREFERENCE_SIGNALS = new Set<DiscoverFeedbackSignal>(["more", "less", "hide"]);

function byCreatedAt(left: DiscoverFeedbackEntry, right: DiscoverFeedbackEntry): number {
  return left.createdAt.localeCompare(right.createdAt);
}

export function summariseDiscoverFeedback(
  entries: readonly DiscoverFeedbackEntry[],
): DiscoverFeedbackSummary {
  const preferences = new Map<string, { topic: string; signal: DiscoverFeedbackSignal }>();
  const saved = new Map<string, { title: string; url: string | null }>();
  const savedTopics = new Map<string, string>();

  for (const entry of sortCopy(entries, byCreatedAt)) {
    if (entry.signal === "saved") {
      saved.set(`${entry.editionId}:${entry.cardId}`, { title: entry.title, url: entry.url });

      if (entry.topic) {
        savedTopics.set(discoverTopicKey(entry.topic), entry.topic);
      }

      continue;
    }

    if (entry.topic && PREFERENCE_SIGNALS.has(entry.signal)) {
      preferences.set(discoverTopicKey(entry.topic), { topic: entry.topic, signal: entry.signal });
    }
  }

  const topicsWith = (signal: DiscoverFeedbackSignal) =>
    [...preferences.values()]
      .filter((preference) => preference.signal === signal)
      .map((preference) => preference.topic);

  return {
    moreTopics: topicsWith("more"),
    lessTopics: topicsWith("less"),
    hiddenTopics: topicsWith("hide"),
    savedTopics: [...savedTopics.values()],
    saved: [...saved.values()].reverse(),
  };
}

export function keepDiscoverFeedbackSince(
  entries: readonly DiscoverFeedbackEntry[],
  since: number,
): DiscoverFeedbackEntry[] {
  return entries.filter((entry) => Date.parse(entry.createdAt) >= since);
}

function listDiscoverTitles(
  entries: readonly DiscoverFeedbackEntry[],
  signals: readonly DiscoverFeedbackSignal[],
  limit: number,
): string[] {
  const titles = sortCopy(entries, byCreatedAt)
    .reverse()
    .filter((entry) => signals.includes(entry.signal))
    .map((entry) => entry.title);

  return [...new Set(titles)].slice(0, limit);
}

export function listOpenedDiscoverTitles(
  entries: readonly DiscoverFeedbackEntry[],
  limit: number,
): string[] {
  return listDiscoverTitles(entries, ["opened", "saved"], limit);
}

export interface DiscoverTaste {
  opened: readonly string[];
  turnedDown: readonly string[];
}

export function readDiscoverTaste(
  entries: readonly DiscoverFeedbackEntry[],
  limit: number,
): DiscoverTaste {
  return {
    opened: listDiscoverTitles(entries, ["opened", "saved", "more"], limit),
    turnedDown: listDiscoverTitles(entries, ["less", "hide"], limit),
  };
}

export function collectCardSignals(
  entries: readonly DiscoverFeedbackEntry[],
  editionId: string,
): Record<string, DiscoverFeedbackSignal[]> {
  const signals: Record<string, DiscoverFeedbackSignal[]> = {};

  for (const entry of sortCopy(entries, byCreatedAt)) {
    if (entry.editionId !== editionId) {
      continue;
    }

    const current = (signals[entry.cardId] ?? []).filter(
      (signal) => !PREFERENCE_SIGNALS.has(entry.signal) || !PREFERENCE_SIGNALS.has(signal),
    );

    signals[entry.cardId] = current.includes(entry.signal) ? current : [...current, entry.signal];
  }

  return signals;
}

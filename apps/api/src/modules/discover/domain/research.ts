import { DISCOVER_RESEARCH_DAYS_KEPT } from "@ngriffin_uk/polychat-schemas";
import {
  comparableHttpUrl,
  headlineTerms,
  isBoilerplate,
  isRecord,
  isSameStory,
  leadParagraphs,
  markdownToPlainText,
  readUrlHost,
  shiftCalendarDate,
} from "@ngriffin_uk/polychat-utility-core";

import { mergeDailyLog, parseDailyLog, renderDailyLog } from "./daily-log";
import { discoverTopicKey } from "./edition";

export const DISCOVER_HEADLINES_TOPIC = "Today's headlines";
export const DISCOVER_RELEVANCE_FLOOR = 0.5;
const RESEARCH_CURRENT_DAYS = 1;
const RESEARCH_NOISE_HOSTS = [
  "accessnewswire.com",
  "businesswire.com",
  "einnews.com",
  "einpresswire.com",
  "globenewswire.com",
  "openpr.com",
  "prnewswire.com",
  "prweb.com",
  "reutersconnect.com",
];
const RESEARCH_NOISE_TITLES = [
  /^(?:the )?\d+ (?:best|top)\b/iu,
  /^(?:the )?best\b.*\b20\d{2}\b/iu,
  /^licensable (?:image|picture)\b/iu,
];

export type DiscoverResultMedia = "watch" | "listen";

export interface DiscoverResearchResult {
  title: string;
  url: string;
  snippet: string;
  source?: string;
  date?: string;
  media?: DiscoverResultMedia;
  image?: string;
  discussion?: string;
  relevance?: number;
  positive?: boolean;
}

export function discoverResultKey(result: DiscoverResearchResult): string {
  return comparableHttpUrl(result.url) ?? result.url;
}

export function keepPositiveDiscoverResults<T extends DiscoverResearchResult>(
  results: readonly T[],
): T[] {
  return results.filter((result) => result.media !== undefined || result.positive === true);
}

function readResultMedia(value: unknown): DiscoverResultMedia | undefined {
  return value === "watch" || value === "listen" ? value : undefined;
}

export interface DiscoverResearchSection {
  date: string;
  results: DiscoverResearchResult[];
}

export interface DiscoverCurrentResearch extends DiscoverResearchSection {
  topic: string;
  ranked?: boolean;
}

const SEARCH_RESULT_DATE = /\b\p{Lu}\p{Ll}{2} \d{1,2}, \d{4}\s*·\s*/gu;
const RESULT_LINE =
  /^\[(.+?)\]\((https?:\/\/\S+?)\)(?: _\((.+?)(?: · (\d{4}-\d{2}-\d{2}))?\)_)?(?: — (.*))?$/u;

function cleanSnippet(value: string): string {
  const text = markdownToPlainText(value).replace(/\s+/gu, " ").trim();

  return leadParagraphs(text, 1_000) || (isBoilerplate(text) ? "" : text);
}

function describeOrigin(result: DiscoverResearchResult): string {
  const source =
    result.source
      ?.replace(/[()_·]/gu, " ")
      .replace(/\s+/gu, " ")
      .trim() ?? "";

  if (!source) {
    return "";
  }

  return ` _(${source}${result.date ? ` · ${result.date}` : ""})_`;
}

export function readResearchResults(value: unknown): DiscoverResearchResult[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((entry) =>
    isRecord(entry) && typeof entry.title === "string" && typeof entry.url === "string"
      ? [
          {
            title: entry.title,
            url: entry.url,
            snippet: typeof entry.snippet === "string" ? entry.snippet : "",
            ...(typeof entry.source === "string" ? { source: entry.source } : {}),
            ...(typeof entry.date === "string" ? { date: entry.date } : {}),
            ...(readResultMedia(entry.media) ? { media: readResultMedia(entry.media) } : {}),
            ...(typeof entry.image === "string" ? { image: entry.image } : {}),
            ...(typeof entry.discussion === "string" ? { discussion: entry.discussion } : {}),
            ...(typeof entry.relevance === "number" ? { relevance: entry.relevance } : {}),
            ...(typeof entry.positive === "boolean" ? { positive: entry.positive } : {}),
          },
        ]
      : [],
  );
}

export function describeResearchResult(result: DiscoverResearchResult): string {
  return `${result.title} (${result.url})${
    result.source ? ` [${result.source}${result.date ? `, ${result.date}` : ""}]` : ""
  }${result.snippet ? `: ${result.snippet}` : ""}`;
}

function renderResearchLine(result: DiscoverResearchResult): string {
  return `[${result.title.replace(/[[\]]/gu, "")}](${result.url})${describeOrigin(result)}${
    result.snippet ? ` — ${result.snippet}` : ""
  }`;
}

function parseResearchLine(line: string): DiscoverResearchResult[] {
  const result = RESULT_LINE.exec(line);

  return result
    ? [
        {
          title: result[1] ?? "",
          url: result[2] ?? "",
          snippet: cleanSnippet(result[5] ?? ""),
          ...(result[3] ? { source: result[3] } : {}),
          ...(result[4] ? { date: result[4] } : {}),
        },
      ]
    : [];
}

export function parseResearchDocument(content: string): DiscoverResearchSection[] {
  return parseDailyLog(content).map((day) => ({
    date: day.date,
    results: day.lines.flatMap(parseResearchLine),
  }));
}

export function mergeResearchDocument(existing: string, section: DiscoverResearchSection): string {
  const days = parseDailyLog(existing);
  const seen = new Set(
    parseResearchDocument(existing)
      .filter((kept) => kept.date !== section.date)
      .flatMap((kept) => kept.results.map((result) => result.url)),
  );
  const fresh = section.results.filter((result) => {
    if (seen.has(result.url)) {
      return false;
    }

    seen.add(result.url);

    return true;
  });

  return renderDailyLog(
    mergeDailyLog(
      days,
      { date: section.date, lines: fresh.map(renderResearchLine) },
      DISCOVER_RESEARCH_DAYS_KEPT,
    ),
  );
}

export function latestResearchSection(content: string): DiscoverResearchSection | null {
  return parseResearchDocument(content)[0] ?? null;
}

export function isResearchNoise(result: DiscoverResearchResult): boolean {
  const host = readUrlHost(result.url).toLowerCase();

  return (
    RESEARCH_NOISE_HOSTS.some((noise) => host === noise || host.endsWith(`.${noise}`)) ||
    RESEARCH_NOISE_TITLES.some((title) => title.test(result.title))
  );
}

export function keepDiscoverTopicResults<T extends DiscoverResearchResult>(
  topic: string,
  results: readonly T[],
): T[] {
  const terms = [...headlineTerms(topic)];
  const needed = Math.ceil(terms.length / 2);

  return results.filter((result) => {
    const text = headlineTerms(`${result.title} ${result.snippet}`);

    return !isResearchNoise(result) && terms.filter((term) => text.has(term)).length >= needed;
  });
}

export function isJudgedDiscoverResult(result: DiscoverResearchResult): boolean {
  return result.relevance !== undefined;
}

export function rankRelevantDiscoverResults<T extends DiscoverResearchResult>(
  results: readonly T[],
): T[] {
  const relevance = (result: T) => result.relevance ?? DISCOVER_RELEVANCE_FLOOR;

  return results
    .filter((result) => relevance(result) >= DISCOVER_RELEVANCE_FLOOR)
    .sort((left, right) => relevance(right) - relevance(left));
}

function leadWithDistinctStories<T extends DiscoverResearchResult>(results: readonly T[]): T[] {
  const leads: Array<{ result: T; terms: ReadonlySet<string> }> = [];
  const repeats: T[] = [];

  for (const result of results) {
    const terms = headlineTerms(result.title);

    if (leads.some((lead) => isSameStory(lead.terms, terms))) {
      repeats.push(result);
    } else {
      leads.push({ result, terms });
    }
  }

  return [...leads.map((lead) => lead.result), ...repeats];
}

export function selectDiscoverTopicResults<T extends DiscoverResearchResult>(
  results: readonly T[],
  input: { limit: number; matchTopic: string | null },
): T[] {
  const kept = results.some(isJudgedDiscoverResult)
    ? rankRelevantDiscoverResults(results)
    : input.matchTopic
      ? keepDiscoverTopicResults(input.matchTopic, results)
      : results;

  return leadWithDistinctStories(kept).slice(0, input.limit);
}

export function tidySearchSnippet<T extends DiscoverResearchResult>(result: T): T {
  const text = result.snippet.replace(SEARCH_RESULT_DATE, "").trim();
  const snippet = text.startsWith(result.title) ? text.slice(result.title.length) : text;

  return { ...result, snippet: snippet.replace(/^[\s·:|–—-]+/u, "") };
}

export function keepRecentDiscoverResults(
  documents: readonly DiscoverCurrentResearch[],
  today: string,
): DiscoverCurrentResearch[] {
  const earliest = shiftCalendarDate(today, -RESEARCH_CURRENT_DAYS);

  return documents.map((document) => ({
    ...document,
    results: document.results.filter((result) => !result.date || result.date >= earliest),
  }));
}

export function selectCurrentResearch(
  documents: ReadonlyArray<{
    topic: string;
    content: string;
    items: readonly DiscoverResearchResult[];
  }>,
  {
    today,
    hiddenTopics,
    positiveNews,
  }: { today: string; hiddenTopics: ReadonlySet<string>; positiveNews: boolean },
): DiscoverCurrentResearch[] {
  const earliest = shiftCalendarDate(today, -RESEARCH_CURRENT_DAYS);

  return documents.flatMap((document) => {
    const section = hiddenTopics.has(discoverTopicKey(document.topic))
      ? null
      : latestResearchSection(document.content);

    if (!section || section.date < earliest || section.results.length === 0) {
      return [];
    }

    const judged = new Map(document.items.map((item) => [item.url, item]));
    const results = positiveNews
      ? section.results.filter((result) => judged.get(result.url)?.positive === true)
      : section.results;

    if (results.length === 0) {
      return [];
    }

    return [
      {
        topic: document.topic,
        ranked: true,
        date: section.date,
        results: results.map((result) => {
          const { relevance, image } = judged.get(result.url) ?? {};

          return {
            ...result,
            ...(relevance === undefined ? {} : { relevance }),
            ...(image ? { image } : {}),
          };
        }),
      },
    ];
  });
}

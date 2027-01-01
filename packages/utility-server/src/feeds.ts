import { parseFeed, type AtomFeed, type JsonFeed, type RdfFeed, type RssFeed } from "feedsmith";

import { AssistantError, ErrorType } from "./errors.js";
import { htmlToPlainText } from "./html-text.js";
import { fetchFollowingSafeRedirects, readResponseTextWithinLimit } from "./http.js";

export const SYNDICATION_ACCEPT_HEADER =
  "application/rss+xml, application/atom+xml, application/feed+json, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.5";

export class SyndicationFeedResponseError extends Error {
  constructor(readonly status: number) {
    super(`The feed answered with ${status}`);
    this.name = "SyndicationFeedResponseError";
  }
}

export interface SyndicationItem {
  title: string;
  url: string;
  summary: string;
  publishedAt: string | null;
  imageUrl: string | null;
}

export interface SyndicationFeed {
  title: string;
  items: SyndicationItem[];
}

interface FeedImage {
  url?: string;
  type?: string;
  medium?: string;
  width?: number;
}

interface FeedEntry {
  title?: string;
  link?: string;
  texts: (string | undefined)[];
  dates: (string | undefined)[];
  images: FeedImage[];
}

type RssItem = RssFeed.Item<string>;
type RdfItem = RdfFeed.Item<string>;
type AtomEntry = AtomFeed.Entry<string>;
type JsonItem = JsonFeed.Item<string>;
type Partially<T> = { [K in keyof T]?: T[K] };

const INLINE_IMAGE = /<img\b[^>]*?\ssrc=["']([^"']+)["']/iu;

function readMediaImages(media: Partially<RssItem>["media"]): FeedImage[] {
  return [
    ...(media?.contents ?? []),
    ...(media?.groups ?? []).flatMap((group) => [
      ...(group.contents ?? []),
      ...(group.thumbnails ?? []),
    ]),
    ...(media?.thumbnails ?? []),
  ].filter(
    (image: FeedImage) =>
      image.type?.startsWith("image/") ||
      image.medium === "image" ||
      (!image.type && !image.medium),
  );
}

function fromRss(item: Partially<RssItem>): FeedEntry {
  return {
    title: item.title,
    link: item.link ?? (item.guid?.isPermaLink === false ? undefined : item.guid?.value),
    texts: [item.description, item.content?.encoded],
    dates: [item.pubDate, item.dc?.dates?.[0]],
    images: [
      ...readMediaImages(item.media),
      ...(item.enclosures ?? []).filter((enclosure) => enclosure.type?.startsWith("image/")),
    ],
  };
}

function fromRdf(item: Partially<RdfItem>): FeedEntry {
  return {
    title: item.title,
    link: item.link,
    texts: [item.description, item.content?.encoded],
    dates: [item.dc?.dates?.[0]],
    images: readMediaImages(item.media),
  };
}

function fromAtom(entry: Partially<AtomEntry>): FeedEntry {
  const links = entry.links ?? [];

  return {
    title: entry.title?.value,
    link: links.find((link) => !link.rel || link.rel === "alternate")?.href,
    texts: [entry.summary?.value, entry.content?.value],
    dates: [entry.published, entry.updated],
    images: [
      ...readMediaImages(entry.media),
      ...links
        .filter((link) => link.rel === "enclosure" && link.type?.startsWith("image/"))
        .map((link) => ({ url: link.href })),
    ],
  };
}

function fromJson(item: Partially<JsonItem>): FeedEntry {
  return {
    title: item.title,
    link: item.url ?? item.external_url,
    texts: [item.summary, item.content_text, item.content_html],
    dates: [item.date_published, item.date_modified],
    images: [{ url: item.image ?? item.banner_image }],
  };
}

function parseSource(source: string) {
  try {
    return parseFeed(source);
  } catch (error) {
    throw new AssistantError(
      "That address did not return a valid feed",
      ErrorType.PARAMS_ERROR,
      400,
      { cause: error instanceof Error ? error.message : String(error) },
    );
  }
}

function readEntries(source: string): { title?: string; entries: FeedEntry[] } {
  const parsed = parseSource(source);

  switch (parsed.format) {
    case "rss":
      return { title: parsed.feed.title, entries: (parsed.feed.items ?? []).map(fromRss) };
    case "rdf":
      return { title: parsed.feed.title, entries: (parsed.feed.items ?? []).map(fromRdf) };
    case "atom":
      return {
        title: parsed.feed.title?.value,
        entries: (parsed.feed.entries ?? []).map(fromAtom),
      };
    case "json":
      return { title: parsed.feed.title, entries: (parsed.feed.items ?? []).map(fromJson) };
  }
}

function resolveUrl(value: string | undefined, base?: string): URL | null {
  return value ? URL.parse(value.trim(), base) : null;
}

function readPublishedAt(dates: FeedEntry["dates"]): string | null {
  const time = Date.parse(dates.find(Boolean) ?? "");

  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function readImageUrl({ images, texts }: FeedEntry, pageUrl: string): string | null {
  const [largest] = images
    .filter((image) => image.url)
    .sort((left, right) => (right.width ?? 0) - (left.width ?? 0));
  const inline = texts
    .map((text) => INLINE_IMAGE.exec(text ?? "")?.[1])
    .find((source) => source !== undefined);
  const url = resolveUrl(largest?.url ?? (inline && htmlToPlainText(inline)), pageUrl);

  return url?.protocol === "https:" ? url.toString() : null;
}

function toSyndicationItem(entry: FeedEntry, base?: string): SyndicationItem | null {
  const url = resolveUrl(entry.link, base)?.toString();

  return url
    ? {
        title: htmlToPlainText(entry.title ?? "") || url,
        url,
        summary: entry.texts.map((text) => htmlToPlainText(text ?? "")).find(Boolean) ?? "",
        publishedAt: readPublishedAt(entry.dates),
        imageUrl: readImageUrl(entry, url),
      }
    : null;
}

export function parseSyndicationFeed(source: string, base?: string): SyndicationFeed {
  const { title, entries } = readEntries(source);

  return {
    title: htmlToPlainText(title ?? ""),
    items: entries.flatMap((entry) => toSyndicationItem(entry, base) ?? []),
  };
}

export async function fetchSyndicationFeed(
  url: string | URL,
  maxBytes: number,
): Promise<SyndicationFeed> {
  const response = await fetchFollowingSafeRedirects(url, {
    headers: { accept: SYNDICATION_ACCEPT_HEADER },
  });

  if (!response.ok) {
    await response.body?.cancel();
    throw new SyndicationFeedResponseError(response.status);
  }

  return parseSyndicationFeed(
    await readResponseTextWithinLimit(response, maxBytes),
    response.url || url.toString(),
  );
}

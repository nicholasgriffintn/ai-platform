import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { rejectAfter, sha256Hex, sleep } from "@ngriffin_uk/polychat-utility-core";
import { getErrorMessage } from "@ngriffin_uk/polychat-utility-server/errors";
import {
  fetchSyndicationFeed,
  type SyndicationItem,
} from "@ngriffin_uk/polychat-utility-server/feeds";

import { KVCache } from "~/infrastructure/cache";
import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import type { DiscoverNewsFeed } from "~/modules/discover/domain/news-categories";
import {
  readResearchResults,
  type DiscoverResearchResult,
} from "~/modules/discover/domain/research";
import {
  DISCOVER_CULTURE_FEEDS,
  musicReleaseSearchUrl,
  readMusicReleases,
  readPopularMusicReleases,
} from "~/modules/discover/domain/signal-sources/culture";
import type {
  DiscoverCultureSource,
  DiscoverSignalRead,
} from "~/modules/discover/domain/signal-sources/types";
import { readReleases } from "~/modules/watching/application/updates";
import { titleUrl } from "~/modules/watching/domain/updates";

import { readPublicJson } from "./public-json";

const logger = getLogger({ prefix: "discover/culture" });
const CULTURE_FEED_BYTES = 5_000_000;
const CULTURE_SOURCE_TIMEOUT_MS = 12_000;
const LISTENBRAINZ_FRESH_URL =
  "https://api.listenbrainz.org/1/explore/fresh-releases/?days=14&sort=release_date&past=true&future=true";
const LISTENBRAINZ_POPULAR_URL =
  "https://api.listenbrainz.org/1/stats/sitewide/artists?range=month&count=1000";
const POPULAR_CACHE_KEY = "discover:popular-music-releases";
const MUSIC_TTL_SECONDS = 6 * 60 * 60;
const MUSICBRAINZ_ATTEMPTS = 5;
const MUSICBRAINZ_RETRY_MS = 1_500;
const MUSICBRAINZ_TIMEOUT_MS = 10_000;
const FILM_DAYS_AHEAD = 14;
const FILM_DAYS_BACK = 30;

async function readFilmReleases(context: ServiceContext): Promise<DiscoverResearchResult[]> {
  const { films } = await readReleases(context, FILM_DAYS_AHEAD, { daysBack: FILM_DAYS_BACK });

  return films.map((film) => ({
    title: film.title,
    url: titleUrl(film.id),
    snippet: film.overview,
    source: "New films",
    date: film.releaseDate,
    media: "watch" as const,
    ...(film.posterUrl ? { image: film.posterUrl } : {}),
  }));
}

async function readArtistReleases({
  culture,
  date,
}: DiscoverSignalRead): Promise<DiscoverResearchResult[]> {
  const url = musicReleaseSearchUrl(culture.artists, date);

  return url ? readMusicReleases(await readMusicBrainz(url), culture.artists) : [];
}

async function readMusicBrainz(url: string, attempt = 1): Promise<unknown> {
  try {
    return await readPublicJson("MusicBrainz", url);
  } catch (error) {
    if (attempt >= MUSICBRAINZ_ATTEMPTS) {
      throw error;
    }

    await sleep(MUSICBRAINZ_RETRY_MS);

    return readMusicBrainz(url, attempt + 1);
  }
}

async function readPopularReleases(): Promise<DiscoverResearchResult[]> {
  const [fresh, popular] = await Promise.all([
    readPublicJson("ListenBrainz", LISTENBRAINZ_FRESH_URL),
    readPublicJson("ListenBrainz", LISTENBRAINZ_POPULAR_URL),
  ]);

  return readPopularMusicReleases(fresh, popular);
}

async function readCachedReleases(
  context: ServiceContext,
  key: string,
  load: () => Promise<DiscoverResearchResult[]>,
): Promise<DiscoverResearchResult[]> {
  const cache = context.env.CACHE ? new KVCache(context.env.CACHE, MUSIC_TTL_SECONDS) : null;
  const cached = readResearchResults(await cache?.get<unknown>(key));

  if (cached.length > 0) {
    return cached;
  }

  const releases = await load();

  await cache?.set(key, releases, { ttl: MUSIC_TTL_SECONDS });

  return releases;
}

async function readMusic(
  context: ServiceContext,
  read: DiscoverSignalRead,
): Promise<DiscoverResearchResult[]> {
  const artistsKey = await sha256Hex([...read.culture.artists].sort().join("\n"));
  const outcomes = await Promise.allSettled([
    readCachedReleases(context, `discover:artist-music-releases:${artistsKey}`, () =>
      rejectAfter(
        readArtistReleases(read),
        MUSICBRAINZ_TIMEOUT_MS,
        "MusicBrainz took too long to answer",
      ),
    ),
    readCachedReleases(context, POPULAR_CACHE_KEY, readPopularReleases),
  ]);
  const failure = outcomes.find((outcome) => outcome.status === "rejected");
  const found = outcomes.flatMap((outcome) =>
    outcome.status === "fulfilled" ? outcome.value : [],
  );

  if (failure && found.length === 0) {
    throw failure.reason;
  }

  if (failure) {
    logger.warn("Some new music releases could not be read", {
      error_message: getErrorMessage(failure.reason),
    });
  }

  return [...new Map(found.map((release) => [release.url, release])).values()];
}

function readCultureReleases(
  context: ServiceContext,
  source: DiscoverCultureSource,
  read: DiscoverSignalRead,
): Promise<DiscoverResearchResult[]> {
  switch (source) {
    case "films":
      return readFilmReleases(context);
    case "music":
      return readMusic(context, read);
    case "books":
      return Promise.resolve([]);
  }
}

async function readCultureFeed(
  feed: DiscoverNewsFeed,
): Promise<{ name: string; items: SyndicationItem[] }> {
  const { items } = await rejectAfter(
    fetchSyndicationFeed(feed.url, CULTURE_FEED_BYTES),
    CULTURE_SOURCE_TIMEOUT_MS,
    `${feed.name} took too long to answer`,
  );

  return { name: feed.name, items };
}

export async function readDiscoverCulture(
  context: ServiceContext,
  source: DiscoverCultureSource,
  read: DiscoverSignalRead,
) {
  const [releases, ...feeds] = await Promise.allSettled([
    rejectAfter(
      readCultureReleases(context, source, read),
      CULTURE_SOURCE_TIMEOUT_MS,
      "New releases took too long to answer",
    ),
    ...DISCOVER_CULTURE_FEEDS[source].map(readCultureFeed),
  ] as const);
  const failures = [releases, ...feeds].flatMap((outcome) =>
    outcome.status === "rejected" ? [outcome.reason] : [],
  );

  for (const failure of failures) {
    logger.warn("Part of Discover's culture picks could not be read", {
      source,
      error_message: getErrorMessage(failure),
    });
  }

  if (failures.length > feeds.length) {
    throw failures[0];
  }

  return {
    releases: releases.status === "fulfilled" ? releases.value : [],
    feeds: feeds.flatMap((outcome) => (outcome.status === "fulfilled" ? [outcome.value] : [])),
  };
}

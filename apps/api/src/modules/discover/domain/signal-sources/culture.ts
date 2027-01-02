import {
  comparableHttpUrl,
  isoDaysBefore,
  readStringArray,
  shiftCalendarDate,
} from "@ngriffin_uk/polychat-utility-core";

import type { DiscoverNewsFeed } from "../news-categories";
import type { DiscoverResearchResult } from "../research";
import { first, joinParts, lines, records } from "./read";
import type {
  DiscoverCultureSource,
  DiscoverCultureTaste,
  DiscoverFirstPartySignal,
  DiscoverSignalRead,
} from "./types";

const CULTURE_ITEM_DAYS = 30;
const CULTURE_ITEMS_PER_FEED = 12;
const RELEASE_DAYS_BACK = 30;
const RELEASE_DAYS_AHEAD = 14;
const RELEASE_LIMIT = 8;
const MUSIC_RELEASE_TYPES = new Set(["album", "ep", "single"]);
const TASTE_LIMIT = 24;
const TASTE_SIGNALS: Readonly<Record<string, keyof DiscoverCultureTaste>> = {
  "listenbrainz-top-artists": "artists",
  "lastfm-top-artists": "artists",
  "trakt-history": "titles",
  "watching-shelf": "titles",
  "hardcover-reading": "titles",
  "readwise-highlights": "titles",
  "youtube-subscriptions": "titles",
};

export const DISCOVER_CULTURE_FEEDS: Record<DiscoverCultureSource, readonly DiscoverNewsFeed[]> = {
  books: [
    { name: "The Guardian", url: "https://www.theguardian.com/books/rss" },
    {
      name: "The New York Times",
      url: "https://rss.nytimes.com/services/xml/rss/nyt/Books.xml",
    },
    { name: "Reactor", url: "https://reactormag.com/feed/" },
  ],
  music: [
    { name: "Pitchfork", url: "https://pitchfork.com/feed/feed-album-reviews/rss" },
    { name: "Pitchfork", url: "https://pitchfork.com/feed/reviews/best/albums/rss" },
    { name: "Stereogum", url: "https://www.stereogum.com/feed/" },
    { name: "NME", url: "https://www.nme.com/feed" },
  ],
  films: [
    { name: "The Guardian", url: "https://www.theguardian.com/film/film+tone/reviews/rss" },
    { name: "RogerEbert.com", url: "https://www.rogerebert.com/feed" },
    { name: "IndieWire", url: "https://www.indiewire.com/feed/" },
    { name: "/Film", url: "https://www.slashfilm.com/feed/" },
  ],
};

export function readDiscoverCultureTaste(
  documents: ReadonlyArray<{ signalId: string; lines: readonly string[] }>,
): DiscoverCultureTaste {
  const taste = { artists: new Set<string>(), titles: new Set<string>() };

  for (const document of documents) {
    const kind = TASTE_SIGNALS[document.signalId];

    for (const line of kind ? document.lines : []) {
      const name = line.split(" · ")[0]?.trim();

      if (kind && name) {
        taste[kind].add(name);
      }
    }
  }

  return {
    artists: [...taste.artists].slice(0, TASTE_LIMIT),
    titles: [...taste.titles].slice(0, TASTE_LIMIT),
  };
}

export function musicReleaseSearchUrl(artists: readonly string[], date: string): string | null {
  const names = artists.map((name) => `artist:"${name.replace(/["\\]/gu, "")}"`);

  if (names.length === 0) {
    return null;
  }

  const window = `[${shiftCalendarDate(date, -RELEASE_DAYS_BACK)} TO ${shiftCalendarDate(date, RELEASE_DAYS_AHEAD)}]`;
  const query = new URLSearchParams({
    query: `(${names.join(" OR ")}) AND firstreleasedate:${window}`,
    fmt: "json",
    limit: "50",
  });

  return `https://musicbrainz.org/ws/2/release-group?${query.toString()}`;
}

export function readMusicReleases(
  result: unknown,
  artists: readonly string[],
): DiscoverResearchResult[] {
  const played = new Set(artists.map((name) => name.toLowerCase()));

  return records(result, ["release-groups"])
    .flatMap((release) => {
      const artist = records(release, ["artist-credit"])
        .map((credit) => first(credit, ["name"]))
        .find((name) => played.has(name.toLowerCase()));
      const kind = first(release, ["primary-type"]).toLowerCase();
      const date = first(release, ["first-release-date"]);
      const title = first(release, ["title"]);
      const id = first(release, ["id"]);

      return artist && title && id && MUSIC_RELEASE_TYPES.has(kind)
        ? [
            {
              title: `${artist}: ${title}`,
              url: `https://musicbrainz.org/release-group/${id}`,
              snippet: `A new ${kind === "ep" ? "EP" : kind} from ${artist}, who they play often. Released ${date}.`,
              source: artist,
              date,
              media: "listen" as const,
              image: `https://coverartarchive.org/release-group/${id}/front-500`,
            },
          ]
        : [];
    })
    .sort((left, right) => right.date.localeCompare(left.date))
    .slice(0, RELEASE_LIMIT);
}

export function readPopularMusicReleases(
  fresh: unknown,
  popular: unknown,
): DiscoverResearchResult[] {
  const ranks = new Map(
    records(popular, ["payload", "artists"]).map((artist, rank) => [
      first(artist, ["artist_mbid"]),
      rank,
    ]),
  );
  const released = new Set<string>();

  return records(fresh, ["payload", "releases"])
    .flatMap((release) => {
      const ids = readStringArray(release.artist_mbids);
      const rank = Math.min(...ids.map((id) => ranks.get(id) ?? Number.POSITIVE_INFINITY));
      const kind = first(release, ["release_group_primary_type"]).toLowerCase();

      return Number.isFinite(rank) &&
        MUSIC_RELEASE_TYPES.has(kind) &&
        !first(release, ["release_group_secondary_type"]) &&
        first(release, ["caa_id"]) &&
        first(release, ["release_group_mbid"])
        ? [{ release, rank, kind }]
        : [];
    })
    .sort((left, right) => left.rank - right.rank)
    .flatMap(({ release, kind }) => {
      const artist = first(release, ["artist_credit_name"]);

      if (released.has(artist)) {
        return [];
      }

      released.add(artist);

      const id = first(release, ["release_group_mbid"]);
      const date = first(release, ["release_date"]);
      const tags = readStringArray(release.release_tags).slice(0, 4).join(", ");

      return [
        {
          title: `${artist}: ${first(release, ["release_name"])}`,
          url: `https://musicbrainz.org/release-group/${id}`,
          snippet: `A new ${kind === "ep" ? "EP" : kind} from ${artist}, released ${date}.${tags ? ` Tagged ${tags}.` : ""}`,
          source: artist,
          date,
          media: "listen" as const,
          image: `https://coverartarchive.org/release-group/${id}/front-500`,
        },
      ];
    })
    .slice(0, RELEASE_LIMIT);
}

function cultureItems(result: unknown, { now }: DiscoverSignalRead): DiscoverResearchResult[] {
  const since = isoDaysBefore(now, CULTURE_ITEM_DAYS);
  const seen = new Set<string>();

  return records(result, ["feeds"]).flatMap((feed) =>
    records(feed, ["items"])
      .flatMap((entry) => {
        const title = first(entry, ["title"]);
        const url = first(entry, ["url"]);
        const key = comparableHttpUrl(url);
        const publishedAt = first(entry, ["publishedAt"]);

        if (!title || !key || seen.has(key) || publishedAt < since) {
          return [];
        }

        seen.add(key);

        return [
          {
            title,
            url,
            snippet: first(entry, ["summary"]).slice(0, 400),
            source: first(feed, ["name"]),
            date: publishedAt.slice(0, 10),
            image: first(entry, ["imageUrl"]) || undefined,
          },
        ];
      })
      .slice(0, CULTURE_ITEMS_PER_FEED),
  );
}

function readReleaseItems(result: unknown): DiscoverResearchResult[] {
  return records(result, ["releases"]).map((release) => {
    const media = first(release, ["media"]);

    return {
      title: first(release, ["title"]),
      url: first(release, ["url"]),
      snippet: first(release, ["snippet"]),
      source: first(release, ["source"]),
      date: first(release, ["date"]),
      image: first(release, ["image"]) || undefined,
      ...(media === "listen" || media === "watch" ? { media } : {}),
    };
  });
}

function describeCultureTaste({ topics, culture }: DiscoverSignalRead): string[] {
  return [...new Set([...culture.artists, ...culture.titles, ...topics])];
}

function createCultureSignal(
  source: DiscoverCultureSource,
  input: Pick<DiscoverFirstPartySignal, "group" | "title" | "description"> & { subject: string },
): DiscoverFirstPartySignal {
  return {
    kind: "first_party",
    id: `culture-${source}`,
    source,
    providerId: source,
    group: input.group,
    title: input.title,
    description: input.description,
    notActivity: true,
    judgedAs: () => input.subject,
    judgedFor: describeCultureTaste,
    items: (result, read) => [...readReleaseItems(result), ...cultureItems(result, read)],
    digest: (result) =>
      lines(
        records(result, ["feeds"]).flatMap((feed) => records(feed, ["items"])),
        (entry) => joinParts(first(entry, ["title"]), first(entry, ["url"])),
      ),
  };
}

export const CULTURE_SIGNALS: readonly DiscoverFirstPartySignal[] = [
  createCultureSignal("books", {
    group: "reading",
    title: "Books",
    description: "Finds new and notable books that suit your taste.",
    subject:
      "Books to read next: new releases, reviews and recommendations of particular books or authors. Industry news, obituaries, daily link round-ups and pieces about film or television do not belong",
  }),
  createCultureSignal("music", {
    group: "listening",
    title: "Music",
    description: "Finds new releases from artists you play, and new music worth hearing.",
    subject:
      "Music to hear next: new albums, songs, reviews and artists worth discovering. Gossip, lawsuits, obituaries and tour cancellations do not belong",
  }),
  createCultureSignal("films", {
    group: "watching",
    title: "Films",
    description: "Finds new films that suit your taste.",
    subject:
      "Films to watch next: new and upcoming releases, reviews and recommendations of particular films. Box office, industry and celebrity news do not belong",
  }),
];

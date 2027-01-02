import z from "zod/v4";

import {
  discoverAudioReleaseSchema,
  discoverDayProfileSchema,
  discoverNowSchema,
} from "./discover-day.js";
import { discoverEpisodeLengthSchema } from "./discover-episodes.js";
import { externalHttpUrlSchema, internalNavigationPathSchema } from "./navigation.js";
import { listSchema } from "./platform/list.js";
import { videoOverviewStyleSchema } from "./study-outputs.js";

export const DISCOVER_CAPABILITY_ID = "discover";
export const DISCOVER_EDITION_KIND = "discover.edition";
export const DISCOVER_FEEDBACK_KIND = "discover.feedback";
export const DISCOVER_RECIPE_ID = "poly-discover";
export const DISCOVER_CRON = "0 7 * * *";
export const DISCOVER_EVENING_CRON = "0 19 * * *";
export const DISCOVER_EDITION_TIMES = ["morning", "evening"] as const;
export const discoverEditionTimeSchema = z.enum(DISCOVER_EDITION_TIMES);
export type DiscoverEditionTime = z.infer<typeof discoverEditionTimeSchema>;
export const DISCOVER_EDITION_RETENTION_DAYS = 14;
export const DISCOVER_LINK_RETENTION_DAYS = 30;
export const DISCOVER_LINK_METADATA_KEY = "discoverLink";
export const DISCOVER_CONTEXT_TOOL_NAME = "read_discover_context";
export const DISCOVER_WRITE_TOOL_NAME = "write_discover_edition";
export const DISCOVER_MAX_CARDS = 12;
export const DISCOVER_MAX_EDITION_CARDS = 160;
export const DISCOVER_ALSO_IN_LIMIT = 4;
export const DISCOVER_MAX_BRIEF_LINES = 5;
export const DISCOVER_MAX_INTERESTS = 8;
export const DISCOVER_CURATE_MAX_LENGTH = 500;
export const DISCOVER_EDITION_VERSION = 1;
export const DISCOVER_JOB_TASK_TYPE = "discover_job";
export const DISCOVER_NOTEBOOK_NAME = "Discover";
export const DISCOVER_SIGNAL_METADATA_KEY = "discoverSignal";
export const DISCOVER_RESEARCH_METADATA_KEY = "discoverResearch";
export const DISCOVER_INTERESTS_METADATA_KEY = "discoverInterests";
export const DISCOVER_ARTICLE_METADATA_KEY = "discoverArticle";
export const DISCOVER_COVERAGE_METADATA_KEY = "discoverCoverage";
export const DISCOVER_BRIEFING_METADATA_KEY = "discoverBriefing";
export const DISCOVER_FRESH_HOURS = 10;
export const DISCOVER_RESEARCH_DAYS_KEPT = 7;
export const DISCOVER_LISTEN_RESEARCH_MINUTES = 30;
export const DISCOVER_HOUSE_COVER_PREFIX = "house-";

function text() {
  return z.string().trim().min(1);
}

const reasonSchema = text().describe(
  "Why this person would care, naming the signal: a chat, a followed topic, feedback or their request.",
);
const topicSchema = text().describe("The interest this belongs to, in two or three words.");
const sensitiveSchema = z
  .boolean()
  .default(false)
  .describe("True when it touches health, sexuality, religion, politics or money.");

export const discoverHrefSchema = z.union([externalHttpUrlSchema, internalNavigationPathSchema]);

export const discoverInterestSchema = z
  .object({
    topic: topicSchema,
    reason: reasonSchema,
    sensitive: sensitiveSchema,
  })
  .strict();

export const DISCOVER_BRIEF_KINDS = [
  "waiting",
  "calendar",
  "topic",
  "weather",
  "on_this_day",
  "note",
] as const;

export const discoverBriefKindSchema = z.enum(DISCOVER_BRIEF_KINDS);

export const discoverBriefLineSchema = z
  .object({
    kind: discoverBriefKindSchema
      .default("note")
      .describe("What sort of line this is, which sets its icon."),
    label: text().describe("A short label such as Waiting on you, Formula 1 or On this day."),
    text: text().describe("One line, under twenty words."),
    href: discoverHrefSchema.optional().describe("Where the line leads, if anywhere."),
  })
  .strict();

const topicCardDraftSchema = z.object({
  kind: z.literal("topic"),
  topic: topicSchema,
  title: text().describe("A headline for today's angle on the topic."),
  angle: text().describe("Two sentences on what is new or worth exploring today."),
  prompt: text().describe("The first message of a chat that explores this angle."),
  reason: reasonSchema,
  sensitive: sensitiveSchema,
});

const readCardDraftSchema = z.object({
  kind: z.literal("read"),
  topic: topicSchema,
  title: text(),
  url: externalHttpUrlSchema.describe("The page, exactly as web search returned it."),
  source: text().describe("The publication or site name."),
  summary: text().describe("What the page says, in one or two sentences."),
  reason: reasonSchema,
  sensitive: sensitiveSchema,
});

const actionCardDraftSchema = z.object({
  kind: z.literal("action"),
  title: text().describe("The thing worth doing, as a short imperative."),
  detail: text().describe("What prompted it and what would happen."),
  when: text().optional().describe("For a repeat, when it would run, such as Sundays 09:00."),
  prompt: text().describe(
    "The message that starts the work in a chat. Ask for confirmation before installing, sending or spending anything.",
  ),
  reason: reasonSchema,
  sensitive: sensitiveSchema,
});

const resurfaceCardDraftSchema = z.object({
  kind: z.literal("resurface"),
  title: text().describe("What to look at again, from the list worth resurfacing."),
  detail: text().describe("One line on why it is worth a second look today."),
  href: discoverHrefSchema.describe("The link from the list worth resurfacing, exactly as given."),
  reason: reasonSchema,
  sensitive: sensitiveSchema,
});

const checkInCardDraftSchema = z.object({
  kind: z.literal("check_in"),
  question: text().describe("A friendly follow-up question about something they mentioned."),
  reason: reasonSchema,
  sensitive: sensitiveSchema,
});

const watchCardDraftSchema = z.object({
  kind: z.literal("watch"),
  topic: topicSchema,
  title: text(),
  url: externalHttpUrlSchema.describe("The video, exactly as the context gave it."),
  source: text().describe("The channel or service it is on."),
  summary: text().describe("What it is and why now, in one or two sentences."),
  reason: reasonSchema,
  sensitive: sensitiveSchema,
});

const listenCardDraftSchema = z.object({
  kind: z.literal("listen"),
  topic: topicSchema,
  title: text(),
  url: externalHttpUrlSchema.describe("The episode or album, exactly as the context gave it."),
  source: text().describe("The show, artist or service."),
  summary: text().describe("What it is and why now, in one or two sentences."),
  reason: reasonSchema,
  sensitive: sensitiveSchema,
});

const eventCardDraftSchema = z.object({
  kind: z.literal("event"),
  title: text().describe("What is happening: an episode airing, a release, a gig, a meeting."),
  when: text().describe("When, as a readable day and time."),
  endsOn: z.iso
    .date()
    .optional()
    .describe(
      "The last day it is still worth showing, as YYYY-MM-DD in their timezone: the day it ends, or the release day for a launch. The card disappears after it.",
    ),
  endTime: z.iso
    .time({ precision: -1 })
    .optional()
    .describe("When it finishes on that day, as 24-hour HH:MM, only when the time is known."),
  where: text().optional().describe("Where, when it has a place or a service."),
  detail: text().describe("One or two sentences on what to expect."),
  url: externalHttpUrlSchema.optional().describe("A link, only when the context gave one."),
  reason: reasonSchema,
  sensitive: sensitiveSchema,
});

const inboxCardDraftSchema = z.object({
  kind: z.literal("inbox"),
  title: text().describe("The subject, tidied."),
  source: text().describe("Who sent it."),
  summary: text().describe("The one thing worth knowing from it."),
  url: externalHttpUrlSchema.optional().describe("A link from the message, when there is one."),
  reason: reasonSchema,
  sensitive: sensitiveSchema,
});

const windDownCardDraftSchema = z.object({
  kind: z.literal("wind_down"),
  topic: topicSchema,
  title: text().describe("Tonight's slow story, as a gentle title."),
  premise: text().describe(
    "Two sentences on where the story wanders: unhurried, low stakes, nothing alarming.",
  ),
  reason: reasonSchema,
  sensitive: sensitiveSchema,
});

export const discoverCardDraftSchema = z.discriminatedUnion("kind", [
  topicCardDraftSchema,
  readCardDraftSchema,
  watchCardDraftSchema,
  listenCardDraftSchema,
  eventCardDraftSchema,
  inboxCardDraftSchema,
  actionCardDraftSchema,
  checkInCardDraftSchema,
  resurfaceCardDraftSchema,
  windDownCardDraftSchema,
]);

const cardIdentity = { id: z.string().min(1).max(80) };

export const discoverCoverIdSchema = z
  .string()
  .regex(/^[a-z0-9-]{1,120}$/u, "A cover id is lowercase letters, digits and dashes");

export const discoverCardSchema = z.discriminatedUnion("kind", [
  topicCardDraftSchema.extend({
    ...cardIdentity,
    coverId: discoverCoverIdSchema.optional(),
    storyId: z
      .string()
      .min(1)
      .optional()
      .describe("The shared story most of this topic's articles belong to, when there is one."),
    coverageSourceId: z
      .string()
      .min(1)
      .optional()
      .describe("The comparison of how outlets covered this topic, once one was asked for."),
  }),
  readCardDraftSchema.extend({
    ...cardIdentity,
    sourceId: z
      .string()
      .min(1)
      .optional()
      .describe("The filed copy of the page in the Discover notebook, when it was read."),
    storyId: z.string().min(1).optional().describe("The shared story this article belongs to."),
    outletCount: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe("How many outlets have covered the story so far."),
    imageUrl: externalHttpUrlSchema.optional(),
    discussionUrl: externalHttpUrlSchema.optional(),
    alsoIn: z
      .array(z.object({ source: z.string().min(1).max(80), url: externalHttpUrlSchema }).strict())
      .max(DISCOVER_ALSO_IN_LIMIT)
      .optional(),
  }),
  watchCardDraftSchema.extend({ ...cardIdentity, imageUrl: externalHttpUrlSchema.optional() }),
  listenCardDraftSchema.extend({ ...cardIdentity, imageUrl: externalHttpUrlSchema.optional() }),
  eventCardDraftSchema.extend(cardIdentity),
  inboxCardDraftSchema.extend(cardIdentity),
  actionCardDraftSchema.extend(cardIdentity),
  checkInCardDraftSchema.extend(cardIdentity),
  resurfaceCardDraftSchema.extend(cardIdentity),
  windDownCardDraftSchema.extend(cardIdentity),
]);

export const DISCOVER_CARD_KINDS = [
  "topic",
  "read",
  "watch",
  "listen",
  "event",
  "inbox",
  "action",
  "check_in",
  "resurface",
  "wind_down",
] as const;

export const DISCOVER_INTEREST_EVIDENCE_LIMIT = 3;

export const DISCOVER_LIVE_CARD_KINDS: readonly DiscoverCardKind[] = [
  "topic",
  "read",
  "watch",
  "listen",
  "wind_down",
];

const discoverInterestEvidenceSchema = z
  .array(text().max(200))
  .min(1)
  .max(DISCOVER_INTEREST_EVIDENCE_LIMIT);

export const discoverInterestInferenceSchema = z
  .object({
    interests: z
      .array(
        z
          .object({
            topic: topicSchema,
            evidence: discoverInterestEvidenceSchema.describe(
              "The lines from today's material that show this interest, each starting with the service it came from.",
            ),
          })
          .strict(),
      )
      .min(1)
      .max(DISCOVER_MAX_INTERESTS)
      .describe("The interests today's material supports, strongest evidence first."),
  })
  .strict();

export const discoverInterestProfileSchema = z.object({
  updatedOn: z.iso.date(),
  interests: z.array(
    z.object({
      topic: text(),
      evidence: z.array(z.string()).max(DISCOVER_INTEREST_EVIDENCE_LIMIT),
      firstSeen: z.iso.date(),
      lastSeen: z.iso.date(),
      days: z.number().int().positive(),
    }),
  ),
});

export const DISCOVER_TOPIC_SEARCH_LIMIT = 2;

export const discoverResearchPlanSchema = z
  .object({
    topics: z
      .array(
        z
          .object({
            topic: text().describe("The topic exactly as given."),
            subject: text()
              .max(300)
              .describe("One sentence on what belongs under this topic and what does not."),
            searches: z
              .array(text().max(100))
              .min(1)
              .max(DISCOVER_TOPIC_SEARCH_LIMIT)
              .describe("News searches, each a few plain keywords."),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();

export type DiscoverResearchPlan = z.infer<typeof discoverResearchPlanSchema>;

export type DiscoverInterestProfile = z.infer<typeof discoverInterestProfileSchema>;

export type DiscoverInterestInference = z.infer<typeof discoverInterestInferenceSchema>;

function keepUsableDiscoverCards(cards: unknown, schema: z.ZodType): unknown {
  if (!Array.isArray(cards)) {
    return cards;
  }

  const usable = cards.filter((card) => schema.safeParse(card).success);

  return usable.length > 0 ? usable : cards;
}

export const composeDiscoverEditionInputSchema = z
  .object({
    greeting: text().describe("A short greeting for the top of the page, without their name."),
    interests: z
      .array(discoverInterestSchema)
      .max(DISCOVER_MAX_INTERESTS)
      .describe("The interests this edition is built around, strongest first."),
    brief: z
      .array(discoverBriefLineSchema)
      .max(DISCOVER_MAX_BRIEF_LINES)
      .describe("The brief at the top of the page, most important first."),
    cards: z
      .preprocess(
        (cards) => keepUsableDiscoverCards(cards, discoverCardDraftSchema),
        z.array(discoverCardDraftSchema).max(DISCOVER_MAX_CARDS),
      )
      .describe("The cards, in the order they should appear."),
  })
  .strict();

export const readDiscoverContextInputSchema = z.object({}).strict();
export const writeDiscoverEditionInputSchema = z
  .object({
    request: z
      .string()
      .trim()
      .max(500)
      .optional()
      .describe(
        "What the person just asked for in this edition, in their words. Leave out for a scheduled edition.",
      ),
  })
  .strict();
export type WriteDiscoverEditionInput = z.infer<typeof writeDiscoverEditionInputSchema>;

const DISCOVER_EDITION_READ_LIMIT = 6;
const DISCOVER_EDITION_ANGLE_LIMIT = 3;
const DISCOVER_EDITION_EXTRA_LIMIT = 6;

export const discoverEditionStoriesSchema = z.object({
  interests: composeDiscoverEditionInputSchema.shape.interests,
  reads: z
    .array(
      readCardDraftSchema
        .pick({ topic: true, url: true, reason: true, sensitive: true })
        .extend({ url: externalHttpUrlSchema.describe("The page, exactly as listed.") }),
    )
    .max(DISCOVER_EDITION_READ_LIMIT)
    .describe("The pages most worth their time today, best first."),
  angles: z
    .array(topicCardDraftSchema)
    .max(DISCOVER_EDITION_ANGLE_LIMIT)
    .describe("Topic cards, for topics worth exploring in a chat."),
});

const cardEvidence = {
  evidence: text().describe(
    "The line in the message this card comes from, copied exactly. A card without one is dropped.",
  ),
};

const extraCardDraftSchema = z.discriminatedUnion("kind", [
  watchCardDraftSchema.extend(cardEvidence),
  listenCardDraftSchema.extend(cardEvidence),
  eventCardDraftSchema.extend(cardEvidence),
  inboxCardDraftSchema.extend(cardEvidence),
  actionCardDraftSchema.extend(cardEvidence),
  checkInCardDraftSchema.extend(cardEvidence),
  resurfaceCardDraftSchema.extend(cardEvidence),
  windDownCardDraftSchema.extend(cardEvidence),
]);

export const discoverEditionExtrasSchema = z.object({
  cards: z
    .preprocess(
      (cards) => keepUsableDiscoverCards(cards, extraCardDraftSchema),
      z.array(extraCardDraftSchema).max(DISCOVER_EDITION_EXTRA_LIMIT),
    )
    .describe("The cards, most useful first. Leave empty when nothing earns one."),
});

export const discoverEditionOpeningSchema = z.object({
  greeting: composeDiscoverEditionInputSchema.shape.greeting,
  brief: z
    .array(
      discoverBriefLineSchema.extend({
        kind: discoverBriefKindSchema.exclude(["on_this_day"]).default("note"),
      }),
    )
    .max(DISCOVER_MAX_BRIEF_LINES - 1)
    .describe("The brief at the top of the page, most important first."),
  onThisDayUrl: z
    .string()
    .nullable()
    .default(null)
    .describe("The link of the On this day event to show, exactly as listed, or null for none."),
});

export type DiscoverEditionExtras = z.infer<typeof discoverEditionExtrasSchema>;
export type DiscoverEditionOpening = z.infer<typeof discoverEditionOpeningSchema>;
export type DiscoverEditionStories = z.infer<typeof discoverEditionStoriesSchema>;

export const discoverEditionContentSchema = z
  .object({
    version: z.literal(DISCOVER_EDITION_VERSION),
    date: z.iso.date(),
    timezone: z.string().min(1),
    greeting: text(),
    interests: z.array(discoverInterestSchema).max(DISCOVER_MAX_INTERESTS),
    brief: z.array(discoverBriefLineSchema).max(DISCOVER_MAX_BRIEF_LINES),
    cards: z.array(discoverCardSchema).max(DISCOVER_MAX_EDITION_CARDS),
    listenSourceId: z.string().min(1).optional(),
    listenRequestedAt: z.iso
      .datetime()
      .optional()
      .describe("When The Perch was queued behind today's research, until it starts recording."),
    episodeId: z.string().min(1).optional(),
    episodeOverBudget: z.boolean().optional(),
    runId: z.string().min(1).optional(),
    episodeFailed: z.boolean().optional(),
    weekSourceId: z.string().min(1).optional(),
    signals: z
      .object({ read: z.array(z.string().min(1)), stale: z.array(z.string().min(1)) })
      .strict()
      .optional(),
    edition: discoverEditionTimeSchema.optional(),
    generatedAt: z.iso.datetime(),
  })
  .strict();

export function isDiscoverListenResearching(
  edition: { listenRequestedAt?: string },
  now: number,
): boolean {
  const requestedAt = edition.listenRequestedAt
    ? Date.parse(edition.listenRequestedAt)
    : Number.NaN;

  return (
    Number.isFinite(requestedAt) && now - requestedAt < DISCOVER_LISTEN_RESEARCH_MINUTES * 60_000
  );
}

export const DISCOVER_FEEDBACK_SIGNALS = ["more", "less", "hide", "saved", "opened"] as const;

export const discoverFeedbackSignalSchema = z.enum(DISCOVER_FEEDBACK_SIGNALS);

export const discoverEditionSchema = discoverEditionContentSchema.extend({
  id: z.string().min(1),
  revision: z.number().int().nonnegative(),
  feedback: z.record(z.string(), z.array(discoverFeedbackSignalSchema)),
});

export const DISCOVER_FEED_LIMIT = 20;

export const discoverFeedUrlSchema = z.url({ protocol: /^https?$/ }).max(2048);

export const discoverSettingsSchema = z.object({
  enabled: z.boolean(),
  pausedReason: z.enum(["person", "budget"]).nullable().optional(),
  timezone: z.string().nullable(),
  curate: z.string().max(DISCOVER_CURATE_MAX_LENGTH),
  positiveNews: z.boolean(),
  location: z.string().nullable(),
  listen: z.boolean(),
  evening: z.boolean(),
  episode: discoverEpisodeLengthSchema,
  style: videoOverviewStyleSchema,
  notify: z.boolean(),
  feeds: z.array(z.string()),
  newsCategories: z.array(
    z.object({
      id: z.string().min(1),
      label: z.string().min(1),
      sources: z.array(z.string()),
      selected: z.boolean(),
    }),
  ),
  sources: z.array(
    z.object({
      providerId: z.string().min(1),
      name: z.string().min(1),
      description: z.string(),
      connected: z.boolean(),
      used: z.boolean(),
      lastReadAt: z.string().nullable(),
      lastError: z.string().nullable(),
    }),
  ),
  installationId: z.string().nullable(),
  episodeCosts: z
    .object({
      short: z.number().int().nonnegative(),
      standard: z.number().int().nonnegative(),
      long: z.number().int().nonnegative(),
    })
    .nullable(),
});

export const updateDiscoverSettingsSchema = z
  .object({
    enabled: z.boolean(),
    timezone: z.string().trim().min(1).max(120).optional(),
    curate: z.string().trim().max(DISCOVER_CURATE_MAX_LENGTH).optional(),
    positiveNews: z.boolean().optional(),
    listen: z.boolean().optional(),
    evening: z.boolean().optional(),
    episode: discoverEpisodeLengthSchema.optional(),
    style: videoOverviewStyleSchema.optional(),
    notify: z.boolean().optional(),
    feeds: z.array(discoverFeedUrlSchema).max(DISCOVER_FEED_LIMIT).optional(),
    newsCategories: z.array(z.string().min(1).max(40)).max(40).optional(),
    source: z
      .object({ providerId: z.string().min(1), used: z.boolean() })
      .strict()
      .optional(),
  })
  .strict();

export const DISCOVER_HEALTH_SUMMARY_KIND = "discover.health_summary";

export const discoverFollowSchema = z.object({
  notebookId: z.string().min(1),
  topic: z.string().min(1),
});

export const followDiscoverTopicSchema = z
  .object({ topic: z.string().trim().min(1).max(60) })
  .strict();

export const discoverFollowParamsSchema = z.object({ notebook_id: z.string().min(1) });

export const discoverUnfollowResponseSchema = z.object({ notebookId: z.string().min(1) });

export const discoverEditionSummarySchema = z.object({
  id: z.string().min(1),
  date: z.iso.date(),
  edition: discoverEditionTimeSchema,
});

export const discoverFeedItemSchema = z.object({
  id: z.string().min(1).max(80),
  revision: z.number().int().positive(),
  sequence: z.number().int().positive(),
  editionId: z.string().min(1),
  providerId: z.string().min(1).optional(),
  card: discoverCardSchema,
  publishedAt: z.iso.datetime().nullable(),
  observedAt: z.iso.datetime(),
  firstShownAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  seen: z.boolean(),
  dismissed: z.boolean(),
  signals: z.array(discoverFeedbackSignalSchema).default([]),
});

export const discoverFeedPageSchema = listSchema(discoverFeedItemSchema).extend({
  unseenCount: z.number().int().nonnegative(),
  updatedAt: z.iso.datetime().nullable(),
});

export type DiscoverFeedItem = z.infer<typeof discoverFeedItemSchema>;
export type DiscoverFeedPage = z.infer<typeof discoverFeedPageSchema>;

export const discoverResponseSchema = z.object({
  settings: discoverSettingsSchema,
  edition: discoverEditionSchema.nullable(),
  editions: z.array(discoverEditionSummarySchema),
  follows: z.array(discoverFollowSchema),
  windDownId: z.string().nullable(),
  dayProfile: discoverDayProfileSchema.optional(),
  now: discoverNowSchema.optional(),
  feed: discoverFeedPageSchema.optional(),
  briefings: z.array(discoverAudioReleaseSchema).optional(),
});

export const discoverSeasonParamsSchema = z.object({ season_id: z.string().min(1) });

export const discoverEditionParamsSchema = z.object({ date: z.iso.date() });

export const discoverEditionQuerySchema = z.object({
  edition: discoverEditionTimeSchema.default("morning"),
});

export const discoverFeedbackRequestSchema = z
  .object({
    editionId: z.string().min(1).max(80),
    cardId: z.string().min(1).max(80),
    signal: discoverFeedbackSignalSchema,
  })
  .strict();

export const discoverFeedbackResponseSchema = z.object({
  cardId: z.string().min(1),
  signals: z.array(discoverFeedbackSignalSchema),
});

export const discoverCoverParamsSchema = z.object({ cover_id: discoverCoverIdSchema });

export const discoverCardParamsSchema = z.object({
  edition_id: z.string().min(1),
  card_id: z.string().min(1).max(80),
});

export const discoverCoverageDraftSchema = z
  .object({
    overview: text().describe("Two sentences on how coverage of the story differs across outlets."),
    agreed: z
      .array(text())
      .max(5)
      .describe("Facts every outlet reports. Leave it empty when they share none."),
    outlets: z
      .array(
        z
          .object({
            source: text().describe("The outlet, named exactly as given."),
            angle: text().describe("How this outlet frames the story, in one sentence."),
          })
          .strict(),
      )
      .describe("One entry per outlet, in the order given."),
    disputed: z
      .array(text())
      .max(5)
      .describe("Points where the outlets disagree or contradict each other."),
    gaps: z
      .array(text())
      .max(4)
      .describe("What only one outlet mentions, or what none of them address."),
  })
  .strict();

export const discoverBriefingDraftSchema = z
  .object({
    overview: text().describe(
      "Two or three sentences on what is actually going on in this topic right now and why it matters.",
    ),
    stories: z
      .array(
        z
          .object({
            headline: text().describe("The development itself, in plain words, not a headline."),
            happened: text().describe(
              "What happened: who did what, with the names, numbers, dates and quotes the reporting gives.",
            ),
            background: text().describe(
              "How it got here: the history, earlier events or how the thing works, so a newcomer can follow.",
            ),
            stakes: text().describe("Why it matters: the consequences and who is affected."),
            views: z
              .array(text())
              .max(4)
              .describe(
                "Different views, arguments or disagreements about it, each saying whose view it is.",
              ),
            next: text().describe("What happens next, the open question or what to watch for."),
          })
          .strict(),
      )
      .min(1)
      .max(4)
      .describe("The stories worth talking about, most substantial first."),
    threads: z
      .array(text())
      .max(5)
      .describe(
        "Questions or connections worth talking through: what ties the stories together, what is surprising, what to make of it.",
      ),
  })
  .strict();

export type DiscoverBriefingDraft = z.infer<typeof discoverBriefingDraftSchema>;

const discoverJobRun = { runId: z.string().min(1).optional() };
const DISCOVER_SOURCE_ENGAGEMENT = /, [\d,.]+ (?:points|upvotes|reactions|votes)$/u;

export function discoverSourceOutlet(source: string): string {
  return source.replace(DISCOVER_SOURCE_ENGAGEMENT, "");
}

export const discoverGatherScopeSchema = z.enum(["full", "feed"]);
export type DiscoverGatherScope = z.infer<typeof discoverGatherScopeSchema>;

export const discoverEditionFollowUpSchema = z.enum(["listen", "episode"]);

export const discoverJobTaskDataSchema = z.discriminatedUnion("job", [
  z
    .object({
      ...discoverJobRun,
      job: z.literal("notification"),
      notificationId: z.string().min(1),
    })
    .strict(),
  z
    .object({
      ...discoverJobRun,
      job: z.literal("current"),
      installationId: z.string().min(1),
      scheduledAt: z.iso.datetime().optional(),
    })
    .strict(),
  z
    .object({
      ...discoverJobRun,
      job: z.literal("audio"),
      installationId: z.string().min(1),
      date: z.iso.date(),
      slot: z.enum(["morning", "evening"]),
    })
    .strict(),
  z
    .object({
      ...discoverJobRun,
      job: z.literal("edition"),
      editionId: z.string().min(1),
      covers: z.boolean().optional(),
      research: z.array(discoverEditionFollowUpSchema).max(2).optional(),
      links: z.boolean().optional(),
      yourWeek: z.boolean().optional(),
      tidy: z.iso.date().optional(),
    })
    .strict(),
  z
    .object({
      ...discoverJobRun,
      job: z.literal("gather"),
      installationId: z.string().min(1).optional(),
      scheduledAt: z.iso.datetime().optional(),
      scope: discoverGatherScopeSchema.optional(),
    })
    .strict(),
  z.object({ ...discoverJobRun, job: z.literal("episode"), editionId: z.string().min(1) }).strict(),
  z
    .object({
      ...discoverJobRun,
      job: z.literal("wind_down"),
      windDownId: z.string().min(1),
      aboutToday: z.boolean().optional(),
      premise: z.string().min(1).optional(),
      notes: z.string().min(1).optional(),
    })
    .strict(),
  z
    .object({ ...discoverJobRun, job: z.literal("season_listen"), seasonId: z.string().min(1) })
    .strict(),
  z
    .object({
      ...discoverJobRun,
      job: z.literal("episode_chapter"),
      episodeId: z.string().min(1),
      chapter: z.number().int().min(0).max(3),
    })
    .strict(),
]);

export const discoverEpisodeResponseSchema = z.object({ episodeId: z.string().min(1) });

export const discoverQueuedResponseSchema = z.object({ queued: z.literal(true) });

export const discoverEditionIdParamsSchema = z.object({ edition_id: z.string().min(1) });

export const discoverEditionRecordingSchema = z.enum(["listen", "week"]);

export const discoverEditionRecordingParamsSchema = z.object({
  edition_id: z.string().min(1),
  recording: discoverEditionRecordingSchema,
});

export type DiscoverEditionRecording = z.infer<typeof discoverEditionRecordingSchema>;

export const discoverListenResponseSchema = z.object({
  sourceId: z
    .string()
    .min(1)
    .nullable()
    .describe("The recording, or null while today's topics are still being researched."),
});

export const discoverRefreshResponseSchema = z.object({
  status: z.enum(["queued", "blocked", "paused", "not_enabled", "no_model"]),
  taskId: z.string().nullable(),
});

export type DiscoverInterest = z.infer<typeof discoverInterestSchema>;
export type DiscoverBriefKind = z.infer<typeof discoverBriefKindSchema>;
export type DiscoverBriefLine = z.infer<typeof discoverBriefLineSchema>;
export type DiscoverCardDraft = z.infer<typeof discoverCardDraftSchema>;
export type DiscoverCard = z.infer<typeof discoverCardSchema>;
export type DiscoverCardKind = DiscoverCard["kind"];
export type ComposeDiscoverEditionInput = z.infer<typeof composeDiscoverEditionInputSchema>;
export type ReadDiscoverContextInput = z.infer<typeof readDiscoverContextInputSchema>;
export type DiscoverEditionContent = z.infer<typeof discoverEditionContentSchema>;
export type DiscoverFeedbackSignal = z.infer<typeof discoverFeedbackSignalSchema>;
export type DiscoverEdition = z.infer<typeof discoverEditionSchema>;
export type DiscoverSettings = z.infer<typeof discoverSettingsSchema>;
export type UpdateDiscoverSettings = z.infer<typeof updateDiscoverSettingsSchema>;
export type DiscoverResponse = z.infer<typeof discoverResponseSchema>;
export type DiscoverEditionSummary = z.infer<typeof discoverEditionSummarySchema>;
export type DiscoverFeedbackRequest = z.infer<typeof discoverFeedbackRequestSchema>;
export type DiscoverFeedbackResponse = z.infer<typeof discoverFeedbackResponseSchema>;
export type DiscoverRefreshResponse = z.infer<typeof discoverRefreshResponseSchema>;
export type DiscoverFollow = z.infer<typeof discoverFollowSchema>;
export type FollowDiscoverTopic = z.infer<typeof followDiscoverTopicSchema>;
export type DiscoverListenResponse = z.infer<typeof discoverListenResponseSchema>;
export type DiscoverJobTaskData = z.infer<typeof discoverJobTaskDataSchema>;
export type DiscoverEditionFollowUp = z.infer<typeof discoverEditionFollowUpSchema>;
export type DiscoverEpisodeResponse = z.infer<typeof discoverEpisodeResponseSchema>;

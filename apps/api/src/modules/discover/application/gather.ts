import {
  connectorOperationRequiresApprovalAsync,
  getConnectorOperationConfigAsync,
  type ComposioOperationsEnvironment,
} from "@ngriffin_uk/polychat-ai-integrations";
import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { inlineTaskSteps, type TaskSteps } from "@ngriffin_uk/polychat-ai-workflows";
import {
  DISCOVER_RECIPE_ID,
  DISCOVER_SIGNAL_METADATA_KEY,
  discoverResearchPlanSchema,
  recipeConnectorProviderSchema,
  type DiscoverGatherScope,
} from "@ngriffin_uk/polychat-schemas";
import {
  containsRecordList,
  describeZonedInstant,
  groupBy,
  isoDaysBefore,
  readStringArray,
  rejectAfter,
} from "@ngriffin_uk/polychat-utility-core";
import { mapWithConcurrency, settleAll } from "@ngriffin_uk/polychat-utility-server/async";
import {
  AssistantError,
  ErrorType,
  getErrorMessage,
} from "@ngriffin_uk/polychat-utility-server/errors";
import { parseJsonRecord } from "@ngriffin_uk/polychat-utility-server/json";
import { z } from "zod/v4";

import {
  withConnectorRunContext,
  type ServiceContext,
} from "~/infrastructure/context/serviceContext";
import { closeComposioConnectorRun } from "~/modules/connectors/application/composio-run";
import {
  DISCOVER_TASTE_LIMIT,
  readDiscoverTaste,
  type DiscoverTaste,
} from "~/modules/discover/domain/feedback";
import { isDiscoverGatherFresh } from "~/modules/discover/domain/freshness";
import {
  listDiscoverCategoryNews,
  matchDiscoverNews,
  pickDiscoverHeadlines,
  selectDiscoverNewsCategories,
  type DiscoverNewsItem,
} from "~/modules/discover/domain/news-categories";
import { DISCOVER_HEADLINES_TOPIC, readResearchResults } from "~/modules/discover/domain/research";
import {
  DISCOVER_SIGNALS,
  isDiscoverConnectorSignal,
  isDiscoverCultureSignal,
  isDiscoverJudgedSignal,
  isDiscoverNewsSignal,
  isDiscoverPublicSignal,
  listDiscoverFeedSignals,
  listDiscoverSignalOperations,
} from "~/modules/discover/domain/signal-catalogue";
import {
  isDiscoverQuotaError,
  renderSignalDocument,
} from "~/modules/discover/domain/signal-document";
import {
  keepUsedDiscoverDocuments,
  selectDiscoverSignals,
} from "~/modules/discover/domain/signal-selection";
import { readDiscoverCultureTaste } from "~/modules/discover/domain/signal-sources/culture";
import { DISCOVER_FEED_PROVIDER_ID } from "~/modules/discover/domain/signal-sources/feeds";
import type {
  DiscoverSignal,
  DiscoverSignalRead,
} from "~/modules/discover/domain/signal-sources/types";
import { withKnowledgeText } from "~/modules/knowledge/application/intake/body";
import { requirePolyContext } from "~/modules/poly/application/poly-context";
import { isPolyContextPaused } from "~/modules/poly/domain/pause";
import { getAssistantRecipe } from "~/modules/recipes/application";
import { SourceRepository } from "~/modules/sources/infrastructure/SourceRepository";

import { queueDiscoverCurrent } from "./current";
import { listDiscoverFeedback } from "./feedback";
import { ensureDiscoverResearchFolder } from "./folders";
import { chooseDiscoverResearchTopics } from "./interests";
import { discoverNewsItemsSchema, readDiscoverNews } from "./news";
import {
  ensureDiscoverNotebook,
  listDiscoverDocumentSources,
  listDiscoverDocuments,
  listDiscoverSignalDocuments,
  readDiscoverDocuments,
  type DiscoverDocuments,
} from "./notebook";
import { judgeDiscoverResults } from "./relevance";
import { planDiscoverResearch } from "./research-plan";
import { readDiscoverRoutine, type DiscoverRoutineSettings } from "./settings";
import { discoverSignalSourceId, writeDiscoverDocument } from "./signal-documents";
import { readDiscoverSignalResult } from "./signal-reads";
import { markDiscoverResultTones } from "./tone";
import { researchDiscoverTopic } from "./topic-research";

const logger = getLogger({ prefix: "discover/gather" });
const NEWS_CANDIDATE_LIMIT = 24;
const HEADLINE_NEWS_DAYS = 1;
const TOPIC_NEWS_DAYS = 3;
const CURATE_TOPIC_LIMIT = 4;
const TOPIC_RESEARCH_CONCURRENCY = 3;
const SIGNAL_PROVIDER_CONCURRENCY = 5;
const SIGNAL_READ_TIMEOUT_MS = 30_000;

export interface DiscoverGatherSummary {
  read: string[];
  stale: string[];
  topics: string[];
}

async function buildSignalSupportLookup(
  env: ComposioOperationsEnvironment,
  signals: readonly DiscoverSignal[],
): Promise<(providerId: string, operation: string) => boolean> {
  const checks = new Map<string, Promise<boolean>>();

  for (const signal of signals) {
    const provider = recipeConnectorProviderSchema.safeParse(signal.providerId);

    if (!provider.success) {
      continue;
    }

    if (!isDiscoverConnectorSignal(signal)) {
      continue;
    }

    for (const operation of listDiscoverSignalOperations(signal)) {
      const key = `${provider.data}:${operation}`;

      if (!checks.has(key)) {
        checks.set(
          key,
          (async () => {
            const config = await getConnectorOperationConfigAsync(env, provider.data, operation);

            return (
              config?.access === "read" &&
              !config.destructive &&
              !(await connectorOperationRequiresApprovalAsync(env, provider.data, operation))
            );
          })(),
        );
      }
    }
  }

  const resolved = new Map<string, boolean>();

  await Promise.all(
    [...checks.entries()].map(async ([key, promise]) => {
      resolved.set(key, await promise);
    }),
  );

  return (providerId: string, operation: string) =>
    resolved.get(`${providerId}:${operation}`) ?? false;
}

export async function listConnectedDiscoverProviders(
  context: ServiceContext,
): Promise<Set<string>> {
  const recipe = await getAssistantRecipe(DISCOVER_RECIPE_ID, {
    context,
    userId: context.requireUser().id,
  });

  return new Set(
    (recipe?.integrations ?? [])
      .filter((integration) => integration.connectionStatus === "connected")
      .map((integration) => integration.providerId),
  );
}

export async function resolveDiscoverSignals(
  context: ServiceContext,
  settings: Pick<
    DiscoverRoutineSettings,
    "location" | "excludedProviders" | "includedProviders" | "feeds"
  >,
) {
  const signals = [...DISCOVER_SIGNALS, ...listDiscoverFeedSignals(settings.feeds)];
  const supports = await buildSignalSupportLookup(context.env, signals);

  return selectDiscoverSignals({
    signals,
    connectedProviders: await listConnectedDiscoverProviders(context),
    excludedProviders: new Set(settings.excludedProviders),
    includedProviders: new Set([...settings.includedProviders, DISCOVER_FEED_PROVIDER_ID]),
    supports,
    hasLocation: Boolean(settings.location),
  });
}

export function curateTopics(curate: string): string[] {
  return curate
    .split(/[\n;]+/u)
    .map((line) => line.replace(/^[-*\d.)\s]+/u, "").trim())
    .filter((line) => line.length > 2 && line.length <= 120)
    .slice(0, CURATE_TOPIC_LIMIT);
}

const discoverSignalOutcomeSchema = z.enum(["read", "failed", "exhausted"]);

type DiscoverSignalOutcome = z.infer<typeof discoverSignalOutcomeSchema>;

async function readSignalInTime(
  context: ServiceContext,
  signal: DiscoverSignal,
  read: DiscoverSignalRead,
): Promise<unknown> {
  const run = withConnectorRunContext(context);

  try {
    return await rejectAfter(
      readDiscoverSignalResult(run, signal, read),
      SIGNAL_READ_TIMEOUT_MS,
      `${signal.title} took too long to answer`,
    );
  } finally {
    await closeComposioConnectorRun(run);
  }
}

export async function readSignal(
  context: ServiceContext,
  notebookId: string,
  signal: DiscoverSignal,
  read: DiscoverSignalRead,
  { taste, positiveNews }: { taste: DiscoverTaste; positiveNews: boolean },
): Promise<DiscoverSignalOutcome> {
  const user = context.requireUser();
  const sourceId = await discoverSignalSourceId(user.id, signal.id);
  const readAt = new Date().toISOString();

  try {
    const result = await readSignalInTime(context, signal, read);
    const lines = signal.digest(result);
    const found = signal.items?.(result, read) ?? [];
    const isNews = isDiscoverNewsSignal(signal.id);
    const judged = isDiscoverJudgedSignal(signal.id)
      ? readResearchResults(
          parseJsonRecord(
            (await context.repositories.get(SourceRepository).getSource(sourceId))?.metadata,
          ).items,
        )
      : [];
    const scored = signal.judgedAs
      ? await judgeDiscoverResults(
          context,
          found,
          {
            subject: signal.judgedAs(read),
            reader: signal.judgedFor?.(read) ?? read.topics,
            taste,
          },
          judged,
        )
      : found;
    const feedItems =
      isNews && positiveNews ? await markDiscoverResultTones(context, scored, judged) : scored;

    if (
      lines.length === 0 &&
      feedItems.length === 0 &&
      !signal.isEmpty?.(result) &&
      containsRecordList(result)
    ) {
      throw new AssistantError(
        `${signal.title} answered, but its reply was not in the shape Discover reads`,
        ErrorType.PROVIDER_ERROR,
        502,
      );
    }

    await writeDiscoverDocument(context, notebookId, {
      id: sourceId,
      origin: "connector",
      kind: "connector",
      title: signal.title,
      provider: signal.providerId,
      content: renderSignalDocument({
        title: signal.title,
        readAt,
        lines,
        error: null,
      }),
      metadata: {
        [DISCOVER_SIGNAL_METADATA_KEY]: signal.id,
        providerId: signal.providerId,
        readAt,
        attemptedAt: readAt,
        date: read.date,
        timezone: read.timezone,
        error: null,
        lines,
        items: feedItems,
      },
    });

    return "read";
  } catch (error) {
    const message = getErrorMessage(error, "This service could not be read");

    logger.warn("A Discover signal could not be read", {
      signal: signal.id,
      error_message: message,
    });
    const existing = await context.repositories.get(SourceRepository).getSource(sourceId);
    const retained = parseJsonRecord(existing?.metadata);

    await writeDiscoverDocument(context, notebookId, {
      id: sourceId,
      origin: "connector",
      kind: "connector",
      title: signal.title,
      provider: signal.providerId,
      content: existing?.content
        ? undefined
        : renderSignalDocument({
            title: signal.title,
            readAt: null,
            lines: [],
            error: message,
          }),
      metadata: {
        [DISCOVER_SIGNAL_METADATA_KEY]: signal.id,
        providerId: signal.providerId,
        readAt: retained.readAt ?? null,
        attemptedAt: readAt,
        date: retained.date ?? null,
        timezone: retained.timezone ?? null,
        error: message.slice(0, 200),
        lines: readStringArray(retained.lines),
        items: readResearchResults(retained.items),
      },
    }).catch((writeError: unknown) => {
      logger.warn("A Discover signal error could not be recorded", {
        signal: signal.id,
        error_message: getErrorMessage(writeError),
      });
    });

    return isDiscoverQuotaError(message) ? "exhausted" : "failed";
  }
}

export async function readSignalsByProvider(
  selected: readonly DiscoverSignal[],
  readOne: (signal: DiscoverSignal) => Promise<DiscoverSignalOutcome>,
): Promise<Pick<DiscoverGatherSummary, "read" | "stale">> {
  const read = new Set<string>();
  const stale = new Set<string>();

  await mapWithConcurrency(
    [...groupBy(selected, (signal) => signal.providerId)],
    SIGNAL_PROVIDER_CONCURRENCY,
    async ([providerId, signals]) => {
      for (const signal of signals) {
        const outcome = await readOne(signal);

        (outcome === "read" ? read : stale).add(providerId);

        if (outcome === "exhausted") {
          return;
        }
      }
    },
  );

  return { read: [...read], stale: [...stale] };
}

export async function runDiscoverGather(
  context: ServiceContext,
  {
    now = new Date(),
    scope = "full",
    steps = inlineTaskSteps,
    installationId,
    scheduledAt,
  }: {
    now?: Date;
    scope?: DiscoverGatherScope;
    steps?: TaskSteps;
    installationId?: string;
    scheduledAt?: string;
  } = {},
): Promise<DiscoverGatherSummary> {
  const settings = await readDiscoverRoutine(context);

  const poly = await requirePolyContext(context);

  if (
    !settings.enabled ||
    isPolyContextPaused(poly, now.getTime()) ||
    (installationId && settings.installationId !== installationId) ||
    (scheduledAt && now.getTime() - Date.parse(scheduledAt) > 2 * 60 * 60 * 1000)
  ) {
    return { read: [], stale: [], topics: [] };
  }

  const timezone = settings.timezone ?? "UTC";
  const zoned = describeZonedInstant(now, timezone);
  const notebookId = await steps.value("notebook", z.string(), async () => {
    const { id } = await ensureDiscoverNotebook(context);

    await ensureDiscoverResearchFolder(context);

    return id;
  });
  const { selected: available } = await resolveDiscoverSignals(context, settings);
  const selected =
    scope === "full"
      ? available
      : available.filter(
          (signal) => isDiscoverPublicSignal(signal) || isDiscoverCultureSignal(signal.id),
        );
  const culture = readDiscoverCultureTaste(
    await listDiscoverSignalDocuments(context, context.requireUser().id),
  );
  const chooseTopics = (refresh: boolean) =>
    chooseDiscoverResearchTopics(context, notebookId, {
      asked: curateTopics(settings.curate),
      today: zoned.date,
      now,
      timezone,
      refresh,
    });
  const knownTopics = await steps.value("signal-topics", z.array(z.string()), () =>
    chooseTopics(false),
  );
  const taste = readDiscoverTaste(
    await listDiscoverFeedback(context, context.requireUser().id),
    DISCOVER_TASTE_LIMIT,
  );
  const readSignals = () =>
    readSignalsByProvider(
      selected.filter((signal) => !signal.needsTopics || knownTopics.length > 0),
      (signal) =>
        steps.value(`signal-read-${signal.id}`, discoverSignalOutcomeSchema, () =>
          readSignal(
            context,
            notebookId,
            signal,
            {
              date: zoned.date,
              timezone,
              now,
              location: settings.location,
              topics: knownTopics,
              culture,
            },
            { taste, positiveNews: settings.positiveNews },
          ),
        ),
    );
  const queueCurrent = () =>
    steps.run("current", async () => {
      await queueDiscoverCurrent(context);
    });

  if (scope === "feed") {
    const signals = await readSignals();

    await queueCurrent();

    return { ...signals, topics: [] };
  }

  const shared = {
    reader: knownTopics,
    taste,
    date: zoned.date,
    country: settings.country,
    positiveNews: settings.positiveNews,
  };
  const headlineSince = isoDaysBefore(now, HEADLINE_NEWS_DAYS);
  const topicSince = isoDaysBefore(now, TOPIC_NEWS_DAYS);
  const place = settings.location ? ` for someone in ${settings.location}` : "";

  const readNews = async (): Promise<DiscoverNewsItem[]> => {
    const categories = selectDiscoverNewsCategories(settings.newsCategoryIds);
    const news =
      categories.length > 0
        ? await steps.value("news", discoverNewsItemsSchema, () =>
            readDiscoverNews(categories, context.env.CACHE),
          )
        : [];

    await settleAll([
      steps.run("headlines", async () => {
        await researchDiscoverTopic(context, notebookId, {
          ...shared,
          topic: DISCOVER_HEADLINES_TOPIC,
          subject: `The most important news of the day${place}`,
          days: HEADLINE_NEWS_DAYS,
          ...(news.length > 0
            ? {
                searches: [],
                candidates: pickDiscoverHeadlines(news, {
                  since: headlineSince,
                  limit: NEWS_CANDIDATE_LIMIT,
                }),
              }
            : { searches: [settings.location ? `${settings.location} news` : "world news"] }),
        });
      }),
      mapWithConcurrency(categories, TOPIC_RESEARCH_CONCURRENCY, (category) =>
        steps.run(`news-${category.id}`, async () => {
          await researchDiscoverTopic(context, notebookId, {
            ...shared,
            topic: category.topic,
            subject: `The ${category.topic} that matters most today`,
            days: TOPIC_NEWS_DAYS,
            searches: [],
            candidates: listDiscoverCategoryNews(news, {
              category: category.id,
              since: topicSince,
              limit: NEWS_CANDIDATE_LIMIT,
            }),
          });
        }),
      ),
    ]);

    return news;
  };

  const signals = await readSignals();
  const news = await readNews();
  const topics = await steps.value("topics", z.array(z.string()), () => chooseTopics(true));
  const plan =
    topics.length > 0
      ? await steps.value("research-plan", discoverResearchPlanSchema.shape.topics, () =>
          planDiscoverResearch(context, {
            topics,
            location: settings.location,
          }),
        )
      : [];

  await mapWithConcurrency(
    plan,
    TOPIC_RESEARCH_CONCURRENCY,
    ({ topic, subject, searches }, index) =>
      steps.run(`topic-${index}`, async () => {
        await researchDiscoverTopic(context, notebookId, {
          ...shared,
          reader: topics,
          topic,
          subject,
          days: TOPIC_NEWS_DAYS,
          searches,
          candidates: matchDiscoverNews(topic, news, {
            since: topicSince,
            limit: NEWS_CANDIDATE_LIMIT,
          }),
        });
      }),
  );

  await queueCurrent();

  return { ...signals, topics };
}

export async function ensureDiscoverGathered(
  context: ServiceContext,
  now = new Date(),
): Promise<DiscoverDocuments> {
  const user = context.requireUser();
  const settings = await readDiscoverRoutine(context);
  const [documents, { selected }] = await Promise.all([
    listDiscoverDocuments(context, user.id),
    resolveDiscoverSignals(context, settings),
  ]);
  const keepUsed = (current: DiscoverDocuments): DiscoverDocuments => ({
    ...current,
    signals: keepUsedDiscoverDocuments(current.signals, {
      selected,
      excludedProviders: settings.excludedProviders,
      positiveNews: settings.positiveNews,
    }),
  });

  if (
    isDiscoverGatherFresh({
      signals: documents.signals,
      research: documents.research,
      expectedSignals: selected.length,
      now: now.getTime(),
    })
  ) {
    return keepUsed(documents);
  }

  await runDiscoverGather(context, { now });

  const notebook = await ensureDiscoverNotebook(context);

  return keepUsed(
    readDiscoverDocuments(
      await withKnowledgeText(context, await listDiscoverDocumentSources(context, notebook.id)),
    ),
  );
}

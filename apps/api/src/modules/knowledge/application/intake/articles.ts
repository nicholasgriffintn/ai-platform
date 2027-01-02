import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import type { KnowledgeOrigin } from "@ngriffin_uk/polychat-schemas";
import { DAY_MS, resolveHttpUrl, truncateForModel } from "@ngriffin_uk/polychat-utility-core";
import { paginate } from "@ngriffin_uk/polychat-utility-server/arrays";
import { mapWithConcurrency } from "@ngriffin_uk/polychat-utility-server/async";
import { getErrorMessage } from "@ngriffin_uk/polychat-utility-server/errors";
import { parseJsonRecord } from "@ngriffin_uk/polychat-utility-server/json";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import { digestDocument } from "~/modules/documents/application/digest";
import {
  commitKnowledgeDocument,
  knowledgeSourceId,
} from "~/modules/knowledge/application/intake/commit";
import { extendKnowledgeExpiry } from "~/modules/knowledge/domain/envelope";
import {
  dedupeArticleCandidates,
  knowledgeArticleKey,
  type KnowledgeArticleCandidate,
  type KnowledgeTarget,
} from "~/modules/knowledge/domain/item";
import { readSourceSummary } from "~/modules/sources/domain/summary";
import { SourceRepository } from "~/modules/sources/infrastructure/SourceRepository";
import { readPageContents } from "~/modules/tools/application/retrieval/page-contents";

const logger = getLogger({ prefix: "sources/knowledge-articles" });
const PAGE_READ_BATCH = 10;
const ARTICLE_FILE_CONCURRENCY = 4;
const MAX_ARTICLE_CHARACTERS = 400_000;

export interface GatheredArticle extends KnowledgeArticleCandidate {
  sourceId: string | null;
}

export interface GatherArticlesOptions {
  origin: KnowledgeOrigin;
  readLimit: number;
  metadata: (candidate: KnowledgeArticleCandidate) => Record<string, unknown>;
  keepDays?: number;
  summarise?: boolean;
}

async function summarisePage(context: ServiceContext, markdown: string): Promise<string | null> {
  try {
    const { summary } = await digestDocument({
      env: context.env,
      user: context.requireUser(),
      markdown,
    });

    return summary.summary;
  } catch (error) {
    logger.warn("A page could not be summarised", { error_message: getErrorMessage(error) });

    return null;
  }
}

async function readArticlePages(
  context: ServiceContext,
  urls: string[],
): Promise<Map<string, string>> {
  const pages = new Map<string, string>();

  for (const batch of paginate(urls, PAGE_READ_BATCH)) {
    try {
      for (const [url, content] of await readPageContents(context, batch)) {
        pages.set(url, content);
      }
    } catch (error) {
      logger.warn("Some pages could not be read", { error_message: getErrorMessage(error) });
    }
  }

  return pages;
}

export async function gatherKnowledgeArticles(
  context: ServiceContext,
  target: KnowledgeTarget,
  candidates: readonly KnowledgeArticleCandidate[],
  options: GatherArticlesOptions,
): Promise<GatheredArticle[]> {
  const keyed = await Promise.all(
    dedupeArticleCandidates(candidates).flatMap((candidate) => {
      const key = knowledgeArticleKey(candidate.url);

      return key
        ? [knowledgeSourceId(target, key).then((sourceId) => ({ candidate, sourceId }))]
        : [];
    }),
  );
  const known = new Map(
    (
      await context.repositories
        .get(SourceRepository)
        .getSourcesByIds(keyed.map((entry) => entry.sourceId))
    )
      .filter((source) => source.project_id === target.projectId && source.status === "available")
      .map((source) => [source.id, source]),
  );
  const contentByUrl = await readArticlePages(
    context,
    keyed
      .filter((entry) => !known.has(entry.sourceId))
      .slice(0, options.readLimit)
      .map((entry) => entry.candidate.url),
  );
  const readAt = new Date().toISOString();
  const expiresAt = options.keepDays
    ? new Date(Date.now() + options.keepDays * DAY_MS).toISOString()
    : null;

  return mapWithConcurrency(
    keyed,
    ARTICLE_FILE_CONCURRENCY,
    async ({ candidate, sourceId }): Promise<GatheredArticle> => {
      const url = resolveHttpUrl(candidate.url);
      const stored = known.get(sourceId);
      const page = url ? contentByUrl.get(url) : undefined;
      const content =
        page === undefined ? undefined : truncateForModel(page, MAX_ARTICLE_CHARACTERS);

      if (!url || (!stored && !content)) {
        return { ...candidate, sourceId: null };
      }

      const summary = stored
        ? (readSourceSummary(parseJsonRecord(stored.metadata))?.summary ?? null)
        : content && options.summarise
          ? await summarisePage(context, content)
          : null;

      try {
        await commitKnowledgeDocument(context, target, {
          id: sourceId,
          origin: options.origin,
          kind: "url",
          title: stored?.title ?? candidate.title.slice(0, 200),
          provider: "web",
          externalUri: url,
          ...(expiresAt
            ? {
                expiresAt: extendKnowledgeExpiry(
                  stored ? parseJsonRecord(stored.metadata) : null,
                  expiresAt,
                  stored !== undefined,
                ),
              }
            : {}),
          content,
          metadata: {
            ...options.metadata(candidate),
            ...(candidate.source ? { source: candidate.source } : {}),
            ...(content === undefined ? {} : { readAt }),
          },
        });
      } catch (error) {
        logger.warn("An article could not be filed", {
          url,
          error_message: getErrorMessage(error),
        });

        return { ...candidate, sourceId: null };
      }

      return { ...candidate, ...(summary ? { snippet: summary } : {}), sourceId };
    },
  );
}

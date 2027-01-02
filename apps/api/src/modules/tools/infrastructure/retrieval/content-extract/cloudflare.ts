import { sleep } from "@ngriffin_uk/polychat-utility-core";
import { getErrorMessage } from "@ngriffin_uk/polychat-utility-server/errors";

import type {
  ContentExtractParams,
  ExtractedContentPayload,
} from "~/modules/tools/application/retrieval/content-extract-port";
import { callBrowserRendering } from "~/modules/tools/infrastructure/browser-rendering";
import type { IEnv, IRequest } from "~/types";

const CLOUDFLARE_TERMINAL_CRAWL_STATUSES = new Set([
  "completed",
  "cancelled_due_to_timeout",
  "cancelled_due_to_limits",
  "cancelled_by_user",
  "errored",
]);

type CloudflareFormat = "markdown" | "content" | "json" | "links" | "scrape" | "snapshot";

type CloudflareCrawlRecord = {
  url: string;
  status: string;
  markdown?: string;
  html?: string;
  json?: unknown;
  links?: string[];
  error?: string;
};

type CloudflareCrawlResult = {
  status: string;
  browserSecondsUsed?: number;
  records?: CloudflareCrawlRecord[];
  cursor?: string | number | null;
};

function toUrlList(urls: string | string[]): string[] {
  return Array.isArray(urls) ? urls : [urls];
}

function formatCloudflareValue(
  value: unknown,
  fallback = "No content returned by Cloudflare Browser Rendering",
): string {
  if (typeof value === "string") {
    return value;
  }

  if (Array.isArray(value)) {
    return value
      .map((entry) => (typeof entry === "string" ? entry : JSON.stringify(entry)))
      .join("\n");
  }

  if (value && typeof value === "object") {
    return JSON.stringify(value, null, 2);
  }

  return fallback;
}

function mapCloudflareResultToRawContent(format: CloudflareFormat, resultPayload: unknown): string {
  if (!resultPayload || typeof resultPayload !== "object") {
    return formatCloudflareValue(resultPayload);
  }

  const payload = resultPayload as Record<string, unknown>;

  if (format === "markdown") {
    return formatCloudflareValue(
      payload.markdown ?? payload.content ?? payload.html ?? resultPayload,
    );
  }

  if (format === "content" || format === "snapshot") {
    return formatCloudflareValue(
      payload.content ?? payload.html ?? payload.snapshot ?? resultPayload,
    );
  }

  if (format === "links") {
    return formatCloudflareValue(payload.links ?? payload.urls ?? resultPayload);
  }

  if (format === "scrape") {
    return formatCloudflareValue(payload.result ?? payload.results ?? resultPayload);
  }

  return formatCloudflareValue(payload.data ?? payload.json ?? resultPayload);
}

async function fetchCloudflareCrawlStatus({
  env,
  jobId,
  cursor,
  limit,
}: {
  env: IEnv;
  jobId: string;
  cursor?: string | number | null;
  limit: number;
}): Promise<CloudflareCrawlResult> {
  const query = new URLSearchParams({ limit: String(limit) });

  if (cursor !== undefined && cursor !== null) {
    query.set("cursor", String(cursor));
  }

  return (await callBrowserRendering({
    env,
    path: `crawl/${encodeURIComponent(jobId)}?${query}`,
  })) as CloudflareCrawlResult;
}

function mapCrawlRecordToExtractedResult(record: CloudflareCrawlRecord): {
  url: string;
  raw_content: string;
} {
  const rawContent =
    record.markdown ||
    record.html ||
    (record.json ? JSON.stringify(record.json, null, 2) : "") ||
    record.links?.join("\n");

  return {
    url: record.url,
    raw_content: rawContent || "No content returned",
  };
}

export async function extractWithCloudflare(
  params: ContentExtractParams,
  req: IRequest,
): Promise<ExtractedContentPayload> {
  const { env } = req;
  const urls = toUrlList(params.urls);
  const format: CloudflareFormat = params.cloudflareFormat ?? "markdown";

  if (params.cloudflareCrawlOptions?.enabled) {
    const crawlOptions = params.cloudflareCrawlOptions;
    const crawlPayload = {
      url: urls[0],
      limit: crawlOptions.limit,
      depth: crawlOptions.depth,
      source: crawlOptions.source || undefined,
      formats: crawlOptions.formats?.length ? crawlOptions.formats : undefined,
      render: crawlOptions.render,
      maxAge: crawlOptions.maxAge,
      modifiedSince: crawlOptions.modifiedSince,
      options: crawlOptions.options,
    };
    const createResponse = (await callBrowserRendering({
      env,
      path: "crawl",
      body: crawlPayload,
    })) as string | { id?: string };

    const jobId = typeof createResponse === "string" ? createResponse : createResponse.id;

    if (!jobId) {
      throw new Error("Cloudflare crawl did not return a job ID");
    }

    const maxPollAttempts = crawlOptions.maxPollAttempts ?? 120;
    const pollIntervalMs = crawlOptions.pollIntervalMs ?? 5000;

    let finalResult: CloudflareCrawlResult | null = null;

    for (let attempt = 0; attempt < maxPollAttempts; attempt += 1) {
      const statusResult = await fetchCloudflareCrawlStatus({
        env,
        jobId,
        limit: 1,
      });

      if (CLOUDFLARE_TERMINAL_CRAWL_STATUSES.has(statusResult.status)) {
        finalResult = statusResult;
        break;
      }

      await sleep(pollIntervalMs);
    }

    if (!finalResult) {
      throw new Error("Cloudflare crawl job did not finish before timeout");
    }

    const allRecords: CloudflareCrawlRecord[] = [];
    let cursor: string | number | null | undefined;

    for (;;) {
      const page = await fetchCloudflareCrawlStatus({
        env,
        jobId,
        cursor,
        limit: 1000,
      });

      if (page.records?.length) {
        allRecords.push(...page.records);
      }

      if (page.cursor === undefined || page.cursor === null) {
        break;
      }

      cursor = page.cursor;
    }

    const completedRecords = allRecords.filter((record) => record.status === "completed");
    const failedRecords = allRecords.filter((record) => record.status !== "completed");

    return {
      results: completedRecords.map(mapCrawlRecordToExtractedResult),
      failed_results: failedRecords.map((record) => ({
        url: record.url,
        error: record.error || `Cloudflare crawl status: ${record.status}`,
      })),
      response_time: finalResult.browserSecondsUsed ?? 0,
    };
  }

  const results: ExtractedContentPayload["results"] = [];
  const failed_results: ExtractedContentPayload["failed_results"] = [];

  for (const url of urls) {
    const requestBody: Record<string, unknown> = { url };

    if (format === "json" && params.cloudflareJsonOptions) {
      Object.assign(requestBody, params.cloudflareJsonOptions);
    }

    if (format === "scrape" && params.cloudflareScrapeOptions?.elements?.length) {
      requestBody.elements = params.cloudflareScrapeOptions.elements;
    }

    try {
      const raw = await callBrowserRendering({
        env,
        path: format,
        body: requestBody,
      });

      results.push({
        url,
        raw_content: mapCloudflareResultToRawContent(format, raw),
      });
    } catch (error) {
      failed_results.push({
        url,
        error: getErrorMessage(error),
      });
    }
  }

  return {
    results,
    failed_results,
    response_time: 0,
  };
}

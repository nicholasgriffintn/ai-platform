import { isRecord } from "@ngriffin_uk/polychat-utility-core";
import { cloudflareAccountUrl } from "@ngriffin_uk/polychat-utility-server/cloudflare";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { IEnv } from "~/types";

interface BrowserRenderingRequest {
  env: IEnv;
  path: string;
  body?: Record<string, unknown>;
  signal?: AbortSignal;
}

export function isBrowserRenderingConfigured(env: IEnv): boolean {
  return Boolean(env.ACCOUNT_ID && env.BROWSER_RENDERING_API_KEY);
}

async function requestBrowserRendering({
  env,
  path,
  body,
  signal,
}: BrowserRenderingRequest): Promise<Response> {
  if (!env.ACCOUNT_ID || !env.BROWSER_RENDERING_API_KEY) {
    throw new AssistantError("Browser rendering is not configured", ErrorType.CONFIGURATION_ERROR);
  }

  const response = await fetch(cloudflareAccountUrl(env.ACCOUNT_ID, `browser-rendering/${path}`), {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${env.BROWSER_RENDERING_API_KEY}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });

  if (!response.ok) {
    throw new AssistantError(await response.text(), ErrorType.PROVIDER_ERROR, response.status);
  }

  return response;
}

async function readResult(response: Response): Promise<unknown> {
  const json: unknown = await response.json();

  return isRecord(json) ? (json.result ?? json) : json;
}

export async function callBrowserRendering(request: BrowserRenderingRequest): Promise<unknown> {
  return readResult(await requestBrowserRendering(request));
}

export async function renderPageScreenshot(
  env: IEnv,
  body: Record<string, unknown>,
): Promise<ArrayBuffer> {
  const response = await requestBrowserRendering({ env, path: "screenshot", body });

  return response.arrayBuffer();
}

export async function renderPageMarkdown({
  env,
  url,
  timeoutMs,
}: {
  env: IEnv;
  url: string;
  timeoutMs: number;
}): Promise<{ markdown: string; browserMs: number }> {
  const response = await requestBrowserRendering({
    env,
    path: "markdown",
    body: { url },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const browserMs = Number(response.headers.get("x-browser-ms-used") ?? 0);
  const result = await readResult(response);

  return {
    markdown: typeof result === "string" ? result : "",
    browserMs: Number.isFinite(browserMs) ? browserMs : 0,
  };
}

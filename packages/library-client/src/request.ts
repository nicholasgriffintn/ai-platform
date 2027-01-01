import type { ListPage } from "@ngriffin_uk/polychat-schemas";

import { fetchApiOrThrow } from "./fetch-wrapper.js";
import type { FetchApiOptions } from "./http.js";
import { getHeaders } from "./utils/headers.js";

export function withQuery(path: string, query?: Record<string, unknown>): string {
  if (!query) {
    return path;
  }

  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "") {
      params.set(key, String(value));
    }
  }

  const search = params.toString();

  return search ? `${path}?${search}` : path;
}

export type RequestJsonOptions = Pick<
  FetchApiOptions,
  "cache" | "headers" | "signal" | "timeoutMs"
>;

type RequestMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export async function requestJson<TResult>(
  path: string,
  method: RequestMethod | Lowercase<RequestMethod>,
  body?: BodyInit | object,
  options: RequestJsonOptions = {},
): Promise<TResult> {
  const headers = new Headers(await getHeaders());

  new Headers(options.headers).forEach((value, key) => headers.set(key, value));

  const response = await fetchApiOrThrow(path, {
    method: method.toUpperCase(),
    headers,
    ...(body === undefined ? {} : { body }),
    ...(options.cache ? { cache: options.cache } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
  });
  const text = await response.text();

  return JSON.parse(text || "null");
}

export async function requestBlob(path: string): Promise<Blob> {
  const response = await fetchApiOrThrow(path, { method: "GET", headers: await getHeaders() });

  return response.blob();
}

export async function listAllPages<TItem>(
  readPage: (after: string | undefined) => Promise<ListPage<TItem>>,
): Promise<TItem[]> {
  const items: TItem[] = [];
  let after: string | undefined;

  for (;;) {
    const page = await readPage(after);

    items.push(...page.data);

    if (!page.has_more || !page.last_id) {
      return items;
    }

    after = page.last_id;
  }
}

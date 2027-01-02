import type { ListPage } from "@ngriffin_uk/polychat-schemas";
import { isRecord } from "@ngriffin_uk/polychat-utility-core";

import type { paths } from "./generated/api.js";
import type { FetchApiOptions } from "./http.js";
import { listAllPages, requestBlob, requestJson, withQuery } from "./request.js";

type HttpMethod = "get" | "post" | "put" | "patch" | "delete";

type SuccessStatus = 200 | 201 | 202 | 204;

export type ApiPath<TMethod extends HttpMethod> = {
  [TPath in keyof paths]: paths[TPath][TMethod] extends { responses: unknown } ? TPath : never;
}[keyof paths];

type Operation<TMethod extends HttpMethod, TPath extends ApiPath<TMethod>> = paths[TPath][TMethod];

type SuccessContent<TOperation> = TOperation extends { responses: infer TResponses }
  ? {
      [TStatus in keyof TResponses & SuccessStatus]: TResponses[TStatus] extends {
        content: infer TContent;
      }
        ? TContent
        : never;
    }[keyof TResponses & SuccessStatus]
  : never;

type JsonContent<TContent> = TContent extends { "application/json": infer TJson } ? TJson : never;

type JsonOrVoid<TJson> = [TJson] extends [never] ? undefined : TJson;

export type ApiResponse<TMethod extends HttpMethod, TPath extends ApiPath<TMethod>> = JsonOrVoid<
  JsonContent<SuccessContent<Operation<TMethod, TPath>>>
>;

type PathInput<TOperation> = TOperation extends { parameters: { path: infer TParams } }
  ? TParams
  : undefined;

type QueryInput<TOperation> = TOperation extends { parameters: { query: infer TQuery } }
  ? TQuery
  : TOperation extends { parameters: { query?: infer TQuery } }
    ? TQuery | undefined
    : undefined;

type RequestContent<TContent> = TContent extends { "application/json": infer TJson }
  ? TJson
  : TContent extends { "multipart/form-data": unknown }
    ? FormData
    : FetchApiOptions["body"];

type BodyInput<TOperation> = TOperation extends { requestBody?: undefined }
  ? undefined
  : TOperation extends { requestBody: { content: infer TContent } }
    ? RequestContent<TContent>
    : TOperation extends { requestBody?: { content: infer TContent } }
      ? RequestContent<TContent> | undefined
      : undefined;

type RequestOptions = Pick<FetchApiOptions, "cache" | "signal" | "timeoutMs" | "headers">;

interface ApiInput<TOperation> extends RequestOptions {
  path: PathInput<TOperation>;
  query: QueryInput<TOperation>;
  body: BodyInput<TOperation>;
}

type OptionalKeys<TInput> = {
  [TKey in keyof TInput]: undefined extends TInput[TKey] ? TKey : never;
}[keyof TInput];

type WithOptionalKeys<TInput> = Omit<TInput, OptionalKeys<TInput>> & Partial<TInput>;

type InputArguments<TInput> = [object] extends [TInput] ? [input?: TInput] : [input: TInput];

export type ApiArguments<
  TMethod extends HttpMethod,
  TPath extends ApiPath<TMethod>,
> = InputArguments<WithOptionalKeys<ApiInput<Operation<TMethod, TPath>>>>;

interface UntypedInput extends RequestOptions {
  path?: unknown;
  query?: unknown;
  body?: unknown;
}

function resolveUrl(path: string, input: UntypedInput = {}, after?: string): string {
  const params = isRecord(input.path) ? input.path : {};
  const resolved = path.replace(/\{([^}]+)\}/g, (_match, name: string) => {
    const value = params[name];

    if (value === undefined) {
      throw new Error(`Missing path parameter "${name}" for ${path}`);
    }

    return encodeURIComponent(String(value));
  });

  return withQuery(resolved, {
    ...(isRecord(input.query) ? input.query : {}),
    ...(after === undefined ? {} : { after }),
  });
}

export function requestApi<TMethod extends HttpMethod, TPath extends ApiPath<TMethod>>(
  method: TMethod,
  path: TPath,
  ...input: ApiArguments<TMethod, TPath>
): Promise<ApiResponse<TMethod, TPath>>;
export function requestApi(
  method: HttpMethod,
  path: string,
  input: UntypedInput = {},
): Promise<unknown> {
  const { body, cache, headers, signal, timeoutMs } = input;

  return requestJson(
    resolveUrl(path, input),
    method,
    typeof body === "object" && body !== null ? body : undefined,
    { cache, headers, signal, timeoutMs },
  );
}

export function requestApiBlob<TPath extends ApiPath<"get">>(
  path: TPath,
  ...input: ApiArguments<"get", TPath>
): Promise<Blob>;
export function requestApiBlob(path: string, input?: UntypedInput): Promise<Blob> {
  return requestBlob(resolveUrl(path, input));
}

type ListPath = {
  [TPath in ApiPath<"get">]: ApiResponse<"get", TPath> extends ListPage<unknown> ? TPath : never;
}[ApiPath<"get">];

type ListItem<TPath extends ListPath> =
  ApiResponse<"get", TPath> extends ListPage<infer TItem> ? TItem : never;

export function listApiItems<TPath extends ListPath>(
  path: TPath,
  ...input: ApiArguments<"get", TPath>
): Promise<ListItem<TPath>[]>;
export function listApiItems(path: string, input?: UntypedInput): Promise<unknown[]> {
  return listAllPages((after) => requestJson(resolveUrl(path, input, after), "get"));
}

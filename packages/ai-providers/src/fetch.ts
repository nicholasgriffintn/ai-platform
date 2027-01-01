import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { sleep } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import {
  readHttpResponseBody,
  readResponseTextWithinLimit,
  ResponseBodyTooLargeError,
  setDefaultHeader,
} from "@ngriffin_uk/polychat-utility-server/http";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";
import {
  compactStringRecord,
  omitUndefinedValues,
} from "@ngriffin_uk/polychat-utility-server/objects";
import {
  buildProviderResponseErrorDetails,
  getProviderErrorMessage,
  getProviderResponseErrorMessage,
  isProviderRateLimit,
  parseProviderRetryAfterMs,
} from "@ngriffin_uk/polychat-utility-server/provider-errors";
import { redactSensitiveTokens } from "@ngriffin_uk/polychat-utility-server/redaction";
import { detectStreaming } from "@ngriffin_uk/polychat-utility-server/streaming";

import type { RequestTarget } from "./transport.js";

const logger = getLogger({ prefix: "lib/providers/fetch" });

const MAX_PROVIDER_ERROR_BODY_BYTES = 64 * 1024;

export interface FetchAIResponseOptions {
  requestTimeout?: number;
  retryDelay?: number;
  maxAttempts?: number;
  backoff?: "exponential" | "linear";
  responseType?: "json" | "raw";
  maxResponseBytes?: number;
  includeErrorBodyInLogs?: boolean;
}

export interface FetchProviderJsonOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  apiKey?: string;
  maxAttempts?: number;
}

function getAiGatewayRequestHeaders(
  headers: Record<string, string>,
  options: FetchAIResponseOptions,
): Record<string, string> {
  return compactStringRecord({
    ...headers,
    "cf-aig-request-timeout": options.requestTimeout?.toString(),
    "cf-aig-max-attempts": options.maxAttempts?.toString(),
    "cf-aig-retry-delay": options.retryDelay?.toString(),
    "cf-aig-backoff": options.backoff,
  });
}

export async function fetchAIResponse<
  T = {
    [key: string]: any;
    eventId?: string;
    log_id?: string;
    cacheStatus?: string;
  },
>(
  provider: string,
  target: RequestTarget,
  body: Record<string, any> | FormData,
  options: FetchAIResponseOptions = {
    retryDelay: 500,
    maxAttempts: 1,
    backoff: "exponential",
    responseType: "json",
  },
): Promise<T> {
  const isFormData = body instanceof FormData;
  const isStreaming = isFormData ? false : detectStreaming(body, target.url);

  const requestBody = isFormData ? body : omitUndefinedValues(body);

  if (isFormData && target.gateway) {
    throw new AssistantError(
      "FormData requests are not supported through AI Gateway routing. Use direct URL endpoints for image edits.",
      ErrorType.PARAMS_ERROR,
    );
  }

  let response: Response;

  const controller = new AbortController();
  const { requestTimeout } = options;
  const headersTimeout =
    requestTimeout === undefined ? undefined : setTimeout(() => controller.abort(), requestTimeout);

  try {
    response = await fetch(target.url, {
      method: "POST",
      headers: target.gateway
        ? getAiGatewayRequestHeaders(target.headers, options)
        : target.headers,
      body: isFormData ? (requestBody as FormData) : JSON.stringify(requestBody),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(headersTimeout);
  }

  const requestId =
    response.headers.get("x-request-id") ??
    response.headers.get("request-id") ??
    response.headers.get("cf-aig-event-id") ??
    undefined;
  const retryAfterMs = parseProviderRetryAfterMs(response.headers.get("retry-after"));

  if (!response.ok) {
    let responseText: string;

    try {
      responseText = await readResponseTextWithinLimit(response, MAX_PROVIDER_ERROR_BODY_BYTES);
    } catch (textError) {
      if (textError instanceof ResponseBodyTooLargeError) {
        responseText = "[provider error body exceeded limit]";
      } else {
        logger.error(`Failed to read response body for ${provider} from ${target.url}:`, {
          error: textError,
          status: response.status,
          statusText: response.statusText,
        });
        throw new AssistantError(
          `Failed to get response for ${provider} from ${target.url}: ${response.statusText}`,
          ErrorType.PROVIDER_ERROR,
          response.status,
          { requestId },
        );
      }
    }

    const errorDetails = buildProviderResponseErrorDetails({
      provider,
      endpoint: target.url,
      status: response.status,
      statusText: response.statusText,
      requestId,
      responseText,
    });

    logger.error(
      `Failed to get response for ${provider} from ${target.url}`,
      options.includeErrorBodyInLogs === false
        ? {
            provider,
            endpoint: target.url,
            status: response.status,
            statusText: response.statusText,
            requestId,
          }
        : errorDetails,
    );

    if (isProviderRateLimit(response.status, errorDetails.responseJson)) {
      throw new AssistantError(
        getProviderErrorMessage(errorDetails.responseJson) || "Rate limit exceeded",
        ErrorType.RATE_LIMIT_ERROR,
        response.status,
        {
          ...errorDetails,
          upstreamStatus: errorDetails.responseJson?.raw_status_code ?? response.status,
          ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
        },
      );
    }

    throw new AssistantError(
      getProviderResponseErrorMessage(errorDetails),
      ErrorType.PROVIDER_ERROR,
      response.status,
      { ...errorDetails, ...(retryAfterMs === undefined ? {} : { retryAfterMs }) },
    );
  }

  if (isStreaming) {
    return response.body as unknown as T;
  }

  if (options.responseType === "raw") {
    return response as unknown as T;
  }

  let data: Record<string, any>;
  let boundedResponseText: string | undefined;
  const responseForLogging = options.maxResponseBytes ? undefined : response.clone();

  try {
    if (options.maxResponseBytes) {
      boundedResponseText = await readResponseTextWithinLimit(response, options.maxResponseBytes);
      const parsed = safeParseJson<Record<string, any>>(boundedResponseText);

      if (!parsed) {
        throw new SyntaxError("Response is not a JSON object");
      }

      data = parsed;
    } else {
      data = (await response.json()) as Record<string, any>;
    }
  } catch (jsonError) {
    if (jsonError instanceof ResponseBodyTooLargeError) {
      throw new AssistantError(
        `${provider} returned a response larger than the configured limit`,
        ErrorType.PROVIDER_ERROR,
        502,
        { requestId },
      );
    }

    let responseText = boundedResponseText ?? "[unavailable]";

    if (responseForLogging) {
      try {
        responseText = await readResponseTextWithinLimit(
          responseForLogging,
          MAX_PROVIDER_ERROR_BODY_BYTES,
        );
      } catch {}
    }

    logger.error(
      `Failed to parse JSON response from ${provider}`,
      options.includeErrorBodyInLogs === false
        ? { error: jsonError instanceof Error ? jsonError.name : "unknown" }
        : {
            error: jsonError,
            responseText: redactSensitiveTokens(responseText.substring(0, 200)),
          },
    );
    throw new AssistantError(
      `${provider} returned invalid JSON response: ${jsonError instanceof Error ? jsonError.message : "Unknown JSON parse error"}`,
      ErrorType.PROVIDER_ERROR,
      502,
      { requestId },
    );
  }

  const eventId = response.headers.get("cf-aig-event-id");
  const log_id = response.headers.get("cf-aig-log-id");
  const cacheStatus = response.headers.get("cf-aig-cache-status");

  const result = { ...data, eventId, log_id, cacheStatus };

  return result as T;
}

const RETRYABLE_JSON_STATUS_CODES = new Set([429, 529]);
const DEFAULT_RETRY_BASE_MS = 500;

async function fetchProviderJsonAttempt<T>(
  provider: string,
  url: string,
  options: FetchProviderJsonOptions,
  classifyRateLimits: boolean,
): Promise<T> {
  const headers = { ...options.headers };

  setDefaultHeader(headers, "Accept", "application/json");

  if (options.apiKey) {
    setDefaultHeader(headers, "Authorization", `Bearer ${options.apiKey}`);
  }

  if (options.body !== undefined) {
    setDefaultHeader(headers, "Content-Type", "application/json");
  }

  const response = await fetch(url, {
    method: options.method ?? "POST",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  const responseBody = await readHttpResponseBody(response);

  if (!response.ok) {
    const errorDetails = buildProviderResponseErrorDetails({
      provider,
      endpoint: url,
      status: response.status,
      statusText: response.statusText,
      responseText: responseBody.raw,
    });
    const retryAfterMs = parseProviderRetryAfterMs(response.headers.get("retry-after"));

    logger.error(`Failed to get response for ${provider} from ${url}`, errorDetails);

    if (classifyRateLimits && RETRYABLE_JSON_STATUS_CODES.has(response.status)) {
      throw new AssistantError(
        getProviderErrorMessage(errorDetails.responseJson) || "Rate limit exceeded",
        ErrorType.RATE_LIMIT_ERROR,
        response.status,
        { ...errorDetails, ...(retryAfterMs === undefined ? {} : { retryAfterMs }) },
      );
    }

    throw new AssistantError(
      getProviderResponseErrorMessage(errorDetails),
      ErrorType.PROVIDER_ERROR,
      response.status,
      { ...errorDetails, ...(retryAfterMs === undefined ? {} : { retryAfterMs }) },
    );
  }

  if (responseBody.parsed === null) {
    throw new AssistantError(
      `${provider} returned invalid JSON response`,
      ErrorType.PROVIDER_ERROR,
      502,
      {
        provider,
        endpoint: url,
        responseText: redactSensitiveTokens(responseBody.raw.substring(0, 200)),
      },
    );
  }

  return responseBody.parsed as T;
}

export async function fetchProviderJson<T>(
  provider: string,
  url: string,
  options: FetchProviderJsonOptions = {},
): Promise<T> {
  const maxAttempts = Math.max(1, Math.floor(options.maxAttempts ?? 1));
  const classifyRateLimits = maxAttempts > 1;

  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fetchProviderJsonAttempt<T>(provider, url, options, classifyRateLimits);
    } catch (error) {
      const statusCode = error instanceof AssistantError ? error.statusCode : 0;

      if (attempt >= maxAttempts || !RETRYABLE_JSON_STATUS_CODES.has(statusCode)) {
        throw error;
      }

      const retryAfterMs =
        error instanceof AssistantError ? error.context?.retryAfterMs : undefined;

      await sleep(
        typeof retryAfterMs === "number" ? retryAfterMs : DEFAULT_RETRY_BASE_MS * attempt,
      );
    }
  }
}

import { isRecord } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { AsyncInvocationStatus, MessageContent } from "./chat.js";
import type { ToolCall } from "./streaming.js";

export interface ProviderPayload {
  response?: string | MessageContent[] | null;
  tool_calls?: ToolCall[] | null;
  citations?: unknown;
  data?: unknown;
  usage?: unknown;
  refusal?: string | null;
  [key: string]: unknown;
}

export type ProviderResponse = ProviderPayload | ReadableStream | Response | ArrayBuffer | string;

export interface ProviderAsyncInvocationResult {
  status: AsyncInvocationStatus;
  result?: ProviderResponse;
  raw: Record<string, unknown>;
}

export function isProviderPayload(
  response: ProviderResponse | null | undefined,
): response is ProviderPayload {
  return (
    isRecord(response) &&
    !(response instanceof ReadableStream) &&
    !(response instanceof Response) &&
    !(response instanceof ArrayBuffer)
  );
}

export function requireProviderPayload(
  response: ProviderResponse | null | undefined,
  provider: string,
): ProviderPayload {
  if (!isProviderPayload(response)) {
    throw new AssistantError(
      `${provider} returned an unexpected response`,
      ErrorType.PROVIDER_ERROR,
      502,
    );
  }

  return response;
}

export function readProviderText(response: ProviderResponse | null | undefined): string {
  return isProviderPayload(response) && typeof response.response === "string"
    ? response.response
    : "";
}

export function readProviderToolCalls(response: ProviderResponse | null | undefined): ToolCall[] {
  return isProviderPayload(response) && Array.isArray(response.tool_calls)
    ? response.tool_calls
    : [];
}

import {
  createAsyncInvocationMetadata,
  mergeAsyncInvocationMetadata,
} from "@ngriffin_uk/polychat-ai-providers";
import type { AsyncInvocationMetadata } from "@ngriffin_uk/polychat-ai-providers";
import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { readTrimmedString } from "@ngriffin_uk/polychat-utility-core";

import { getChatProvider, listChatProviders } from "~/infrastructure/providers/capabilities/chat";
import { resolveExecutableModelForRequest } from "~/modules/models/application/access";
import { buildMessageParts } from "~/modules/responses/application/engine/messages/parts";
import type { ChatCompletionParameters, Message } from "~/types";

import type { AsyncInvocationHandler, AsyncRefreshContext, AsyncRefreshResult } from "./types";

const logger = getLogger({
  prefix: "services/completions/async/handler",
});

async function buildBaseParams(
  metadata: AsyncInvocationMetadata,
  message: Message,
  context: AsyncRefreshContext,
): Promise<ChatCompletionParameters> {
  const model = message.model || readTrimmedString(metadata.context?.version);
  const resolved = await resolveExecutableModelForRequest({
    env: context.env,
    user: context.user,
    model,
    provider: metadata.provider,
  });

  return {
    model,
    env: context.env,
    messages: [],
    completion_id: context.conversationId,
    credentialAuthority: resolved.credentialAuthority,
  };
}

function resolveContent(
  fallback: Message["content"],
  hint?: Message["content"],
): Message["content"] {
  if (!hint) {
    return fallback;
  }

  if (Array.isArray(hint) && hint.length === 0) {
    return fallback;
  }

  return hint;
}

function resolveHint(
  metadata: AsyncInvocationMetadata,
  key: keyof NonNullable<AsyncInvocationMetadata["contentHints"]>,
): Message["content"] | undefined {
  return metadata.contentHints?.[key as "placeholder" | "progress" | "failure"];
}

async function handleCompletion(
  metadata: AsyncInvocationMetadata,
  message: Message,
  context: AsyncRefreshContext,
  formattedResult: any,
  raw: Record<string, any>,
): Promise<AsyncRefreshResult> {
  const previous =
    ((message.data as Record<string, any> | undefined)?.asyncInvocation as
      | AsyncInvocationMetadata
      | undefined) || metadata;

  const now = Date.now();
  const mergedInvocation = mergeAsyncInvocationMetadata(previous, {
    ...metadata,
    status: "completed",
    completedAt: now,
    lastCheckedAt: now,
    lastResult: raw,
  });

  const mergedData = {
    ...message.data,
    ...formattedResult?.data,
    asyncInvocation: mergedInvocation,
  };

  const updatedMessage: Message = {
    ...message,
    content: formattedResult?.response ?? message.content,
    citations: formattedResult?.citations ?? message.citations,
    data: mergedData,
    log_id: formattedResult?.log_id ?? message.log_id,
    status: "completed",
    tool_calls: formattedResult?.tool_calls ?? message.tool_calls,
    usage: formattedResult?.usage ?? formattedResult?.usageMetadata ?? message.usage,
  };

  updatedMessage.parts = buildMessageParts(updatedMessage);

  await context.conversationManager.update(context.conversationId, [updatedMessage]);

  return { status: "completed", message: updatedMessage };
}

async function handleFailure(
  metadata: AsyncInvocationMetadata,
  message: Message,
  context: AsyncRefreshContext,
  raw: Record<string, any>,
): Promise<AsyncRefreshResult> {
  const previous =
    ((message.data as Record<string, any> | undefined)?.asyncInvocation as
      | AsyncInvocationMetadata
      | undefined) || metadata;

  const now = Date.now();
  const mergedInvocation = mergeAsyncInvocationMetadata(previous, {
    ...metadata,
    status: "failed",
    lastCheckedAt: now,
    lastResult: raw,
  });

  const failureContent = resolveContent(message.content, resolveHint(metadata, "failure"));

  const updatedMessage: Message = {
    ...message,
    content: failureContent,
    status: "failed",
    data: {
      ...message.data,
      asyncInvocation: mergedInvocation,
      error: raw?.error || raw?.status || "FAILED",
    },
  };

  updatedMessage.parts = buildMessageParts(updatedMessage);

  await context.conversationManager.update(context.conversationId, [updatedMessage]);

  return { status: "failed", message: updatedMessage };
}

async function handleProgress(
  metadata: AsyncInvocationMetadata,
  message: Message,
  context: AsyncRefreshContext,
  raw: Record<string, any>,
): Promise<AsyncRefreshResult> {
  const previous =
    ((message.data as Record<string, any> | undefined)?.asyncInvocation as
      | AsyncInvocationMetadata
      | undefined) || metadata;

  const mergedInvocation = mergeAsyncInvocationMetadata(previous, {
    ...metadata,
    status: "in_progress",
    lastCheckedAt: Date.now(),
    lastResult: raw,
  });

  const progressContent = resolveContent(
    message.content,
    resolveHint(metadata, "progress") ?? resolveHint(metadata, "placeholder"),
  );

  const inProgressMessage: Message = {
    ...message,
    content: progressContent,
    data: {
      ...message.data,
      asyncInvocation: mergedInvocation,
    },
    status: "in_progress",
  };

  inProgressMessage.parts = buildMessageParts(inProgressMessage);

  await context.conversationManager.update(context.conversationId, [inProgressMessage]);

  return { status: "in_progress", message: inProgressMessage };
}

export const handleAsyncInvocation: AsyncInvocationHandler = async (
  metadata,
  message,
  context,
): Promise<AsyncRefreshResult> => {
  const availableProviders = listChatProviders();

  if (!availableProviders.includes(metadata.provider)) {
    logger.warn("Skipping async refresh for unknown provider", {
      provider: metadata.provider,
    });

    // @ts-ignore
    return { status: message.status ?? "in_progress", message };
  }

  const provider = getChatProvider(metadata.provider, {
    env: context.env,
    user: context.user,
  });

  if (!provider?.getAsyncInvocationStatus) {
    logger.warn("Provider does not support async polling", {
      provider: metadata.provider,
    });

    return handleProgress(
      createAsyncInvocationMetadata(metadata),
      message,
      context,
      metadata.initialResponse || {},
    );
  }

  try {
    const params = await buildBaseParams(metadata, message, context);
    const result = await provider.getAsyncInvocationStatus(metadata, params, context.user?.id);

    if (result.status === "completed" && result.result) {
      return handleCompletion(metadata, message, context, result.result, result.raw);
    }

    if (result.status === "failed") {
      return handleFailure(metadata, message, context, result.raw);
    }

    return handleProgress(metadata, message, context, result.raw);
  } catch (error) {
    logger.error("Failed to refresh async invocation", {
      error,
      provider: metadata.provider,
      id: metadata.id,
      type: metadata.type,
    });

    return handleProgress(metadata, message, context, metadata.initialResponse || {});
  }
};

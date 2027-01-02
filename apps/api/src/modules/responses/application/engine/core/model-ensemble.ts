import { userCreditActor, recordModelTurnUsage } from "@ngriffin_uk/polychat-ai-billing";
import { readProviderText } from "@ngriffin_uk/polychat-ai-providers";
import {
  extractUsagePayload,
  normaliseTokenUsage,
  getLogger,
} from "@ngriffin_uk/polychat-ai-telemetry";
import {
  assistantMessageAddedEvent,
  assistantMessageDoneEvent,
  type ModelConfigInfo,
  type ResponseEventInput,
} from "@ngriffin_uk/polychat-schemas";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { runAgentLoop } from "~/modules/responses/application/engine/agent/agent-loop";
import type { ChatEventSink } from "~/modules/responses/application/engine/streaming/emitter";
import { getAIResponse } from "~/modules/responses/application/engine/streaming/responses";
import { createChatContextPublisher } from "~/modules/responses/application/runs/context-state";
import { createChatRetryStatePublisher } from "~/modules/responses/application/runs/retry-state";
import { createUsageRuntime } from "~/modules/usage/application/runtime";
import type { Message } from "~/types";

import { createTurnStream, type TurnStreamParams } from "./turn-stream";

const logger = getLogger({ prefix: "services/chat/core/model-ensemble" });

function isPrimaryMessageCompletion(event: ResponseEventInput): boolean {
  return (
    event.type === "response.content_part.done" ||
    (event.type === "response.output_item.done" && event.item.type === "message")
  );
}

export type CreateModelEnsembleStreamParams = TurnStreamParams & {
  models: ModelConfigInfo[];
  usageScopeId: string;
};

export function createModelEnsembleStream(params: CreateModelEnsembleStreamParams): ReadableStream {
  const secondaryModels = params.models.slice(1);

  return createTurnStream(params, async ({ stream, stopSignal }) => {
    const secondaryResponses = secondaryModels.map((modelConfig, index) =>
      requestSecondaryAnswer(params, modelConfig, index),
    );
    const messageId = generateId();
    const primarySink: ChatEventSink = {
      write: async (event) => {
        if (!isPrimaryMessageCompletion(event)) {
          await stream.write(event);
        }
      },
    };
    const header = `Using the following models: ${params.models
      .map((modelConfig) => modelConfig.displayName)
      .join(", ")}\n\n`;

    await stream.write(
      assistantMessageAddedEvent(messageId, {
        created: Date.now(),
        model: params.model,
        provider: params.provider,
        platform: params.platform,
      }),
    );
    await stream.write({ type: "response.output_text.delta", item_id: messageId, delta: header });

    const primary = await runAgentLoop({
      ...params,
      openedMessageId: messageId,
      sink: primarySink,
      shouldStop: stopSignal.shouldStop,
      signal: stopSignal.signal,
      onRetryState: createChatRetryStatePublisher({
        sink: primarySink,
        runLifecycle: params.runLifecycle,
      }),
      onContextSnapshot:
        createChatContextPublisher({ sink: primarySink, runLifecycle: params.runLifecycle }) ??
        params.onContextSnapshot,
    });

    const secondaryText = await streamSecondaryAnswers(
      stream,
      messageId,
      secondaryModels,
      secondaryResponses,
    );

    const merged = await mergeStoredAnswer({
      params,
      primaryMessage: primary.finalMessage,
      content: `${header}${asText(primary.finalMessage)}${secondaryText}`,
      secondaryModels,
    });

    await stream.write(
      assistantMessageDoneEvent(
        {
          id: merged.id ?? messageId,
          created: merged.timestamp,
          model: merged.model,
          provider: params.provider,
          platform: merged.platform,
          provenance: merged.provenance,
          usage: merged.usage,
          citations: merged.citations,
          data: merged.data,
          parts: merged.parts,
        },
        "stop",
      ),
    );
    await stream.write({ type: "response.content_part.done", item_id: merged.id ?? messageId });

    return primary;
  });
}

async function requestSecondaryAnswer(
  params: CreateModelEnsembleStreamParams,
  modelConfig: ModelConfigInfo,
  index: number,
): Promise<string> {
  try {
    const response = await getAIResponse({
      ...params.requestParams,
      model: modelConfig.model,
      provider: modelConfig.provider,
      stream: false,
      disable_functions: true,
      enabled_tools: [],
      tools: undefined,
    });

    if (response instanceof ReadableStream) {
      throw new AssistantError(
        "A secondary model returned a stream for a buffered request",
        ErrorType.PROVIDER_ERROR,
      );
    }

    const rawUsage = extractUsagePayload(response);

    await recordModelTurnUsage(
      createUsageRuntime({ env: params.env, repositories: params.context?.repositories }),
      {
        actor: params.context?.user?.id ? userCreditActor(params.context.user.id) : null,
        usage: normaliseTokenUsage(rawUsage),
        rawUsage,
        model: modelConfig.model,
        provider: modelConfig.provider,
        completionId: params.completionId,
        messageId: `ensemble:${params.usageScopeId}:${index}:${modelConfig.model}`,
        conversationId: params.completionId,
        runId: params.runId ?? null,
        runAttempt: params.runAttempt ?? null,
        provenance: params.provenance
          ? {
              ...params.provenance,
              model: modelConfig.model,
              vendor: modelConfig.provider,
            }
          : undefined,
      },
    );

    return readProviderText(response);
  } catch (error) {
    logger.error("Secondary model failed", { error, model: modelConfig.model });

    return "";
  }
}

async function streamSecondaryAnswers(
  sink: ChatEventSink,
  messageId: string,
  secondaryModels: ModelConfigInfo[],
  responses: Promise<string>[],
): Promise<string> {
  let combined = "";

  for (const [index, response] of responses.entries()) {
    const modelName = secondaryModels[index]?.displayName || "Secondary model";
    const answer = await response;
    const section = answer
      ? `\n\n***\n### ${modelName} response\n\n${answer}`
      : `\n\n***\n### ${modelName} response\n\nThis model did not return an answer.`;

    combined += section;
    await sink.write({ type: "response.output_text.delta", item_id: messageId, delta: section });
  }

  return combined;
}

function asText(message?: Message): string {
  if (!message) {
    return "";
  }

  if (typeof message.content === "string") {
    return message.content;
  }

  return (
    (message.content as { type?: string; text?: string }[]).find((part) => part.type === "text")
      ?.text ?? ""
  );
}

async function mergeStoredAnswer({
  params,
  primaryMessage,
  content,
  secondaryModels,
}: {
  params: CreateModelEnsembleStreamParams;
  primaryMessage?: Message;
  content: string;
  secondaryModels: ModelConfigInfo[];
}): Promise<Message> {
  const merged: Message = {
    ...primaryMessage,
    role: "assistant",
    content,
    parts: [{ type: "text", text: content, timestamp: primaryMessage?.timestamp ?? Date.now() }],
    data: {
      ...primaryMessage?.data,
      includesSecondaryModels: true,
      secondaryModels: secondaryModels.map((modelConfig) => modelConfig.model),
    },
  };

  try {
    const conversation = await params.conversationManager.get(params.completionId);
    const primaryMessageId = primaryMessage?.id;
    const targetIndex = primaryMessageId
      ? conversation.findIndex((message) => message.id === primaryMessageId)
      : -1;

    if (targetIndex === -1) {
      logger.error("Could not find the primary message to merge the combined model answers into", {
        completionId: params.completionId,
        primaryMessageId: primaryMessageId ?? null,
        storedMessages: conversation.length,
        secondaryModels: secondaryModels.map((modelConfig) => modelConfig.model),
      });

      return merged;
    }

    const replaced = conversation.map((message, index) =>
      index === targetIndex ? merged : message,
    );

    await params.conversationManager.update(params.completionId, replaced);
  } catch (error) {
    logger.error("Failed to store the combined model answers", {
      error,
      completionId: params.completionId,
    });
  }

  return merged;
}

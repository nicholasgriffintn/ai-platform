import { recordModelTurnUsage } from "@ngriffin_uk/polychat-ai-billing";
import type { UsageEmissionDelivery, UsageEmissionOutcome } from "@ngriffin_uk/polychat-ai-billing";
import type { NormalisedTokenUsage } from "@ngriffin_uk/polychat-ai-telemetry";
import {
  AGENT_HARNESS_PROVIDER,
  assistantMessageDoneEvent,
  type InferenceImpact,
  type RunProvenance,
} from "@ngriffin_uk/polychat-schemas";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { nonEmptyToolCallsOrNull } from "@ngriffin_uk/polychat-utility-server/tool-calls";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import { Guardrails } from "~/infrastructure/providers/capabilities/guardrails";
import type { ConversationManager } from "~/modules/conversations/application/manager";
import { expandTurnArtifactEdits } from "~/modules/responses/application/engine/agent/artifact-edit-expansion";
import { formatAssistantMessage } from "~/modules/responses/application/engine/messages/assistant-format";
import { buildMessageParts } from "~/modules/responses/application/engine/messages/parts";
import type { ChatEventSink } from "~/modules/responses/application/engine/streaming/emitter";
import { withCrisisSignpost } from "~/modules/responses/domain/crisis-signposting";
import { describeGuardrailBlock } from "~/modules/responses/domain/guardrails";
import { buildAssistantMessageData } from "~/modules/responses/domain/mode-metadata";
import { createUsageRuntime } from "~/modules/usage/application/runtime";
import type {
  ChatMode,
  ChatRequestOptions,
  IEnv,
  IUserSettings,
  Message,
  MessagePart,
  Platform,
  ToolCall,
} from "~/types";

export interface TurnOutput {
  content: string;
  error?: unknown;
  thinking?: string;
  signature?: string;
  toolCalls: ToolCall[];
  citations?: unknown;
  usage?: NormalisedTokenUsage | null;
  rawUsage?: unknown;
  impact?: InferenceImpact | null;
  serviceTier?: string;
  structuredData?: unknown;
  refusal?: string | null;
  annotations?: unknown;
  parts?: MessagePart[];
  status?: string;
  logId?: string;
  stopped?: boolean;
  activityStreamed?: boolean;
}

export interface FinaliseAssistantTurnParams {
  turn: TurnOutput;
  messageId: string;
  sink: ChatEventSink;
  conversationManager: ConversationManager;
  completionId: string;
  env: IEnv;
  model: string;
  provider: string;
  platform: Platform;
  mode: ChatMode;
  context?: ServiceContext;
  userSettings?: IUserSettings;
  requestOptions?: ChatRequestOptions;
  guardrailPrompt?: string;
  crisisSignpost?: boolean;
  runId?: string;
  runAttempt?: number;
  provenance?: RunProvenance;
  usageDelivery?: UsageEmissionDelivery;
}

export interface FinalisedAssistantTurn {
  message: Message;
  guardrailsPassed: boolean;
  guardrailViolations: unknown[];
}

export function usageReservationOutcome(outcome: UsageEmissionOutcome): "settled" | "released" {
  return outcome === "queued" || outcome === "written" ? "settled" : "released";
}

export async function finaliseAssistantTurn(
  params: FinaliseAssistantTurnParams,
): Promise<FinalisedAssistantTurn> {
  const { turn, sink, env, model, completionId, context } = params;

  const guardrailResult = await validateOutput(params);
  const editedTurn = guardrailResult.passed
    ? await expandTurnArtifactEdits({
        turn,
        loadHistory: () => params.conversationManager.get(completionId),
      })
    : { turn, changed: false };
  const signposted =
    guardrailResult.passed && params.crisisSignpost === true && turn.toolCalls.length === 0;
  const visibleTurn = guardrailResult.passed
    ? signposted
      ? signpostTurn(editedTurn.turn)
      : editedTurn.turn
    : {
        ...turn,
        content: guardrailResult.error,
        thinking: undefined,
        signature: undefined,
        toolCalls: [],
        citations: [],
        structuredData: undefined,
        refusal: null,
        annotations: null,
        parts: [],
      };

  const auditedUsage = turn.usage;

  const assistantMessage = formatAssistantMessage({
    id: params.messageId,
    content: visibleTurn.content,
    thinking: visibleTurn.thinking ?? "",
    signature: visibleTurn.signature ?? "",
    citations: (visibleTurn.citations as string[]) ?? [],
    tool_calls: visibleTurn.toolCalls,
    usage: auditedUsage,
    impact: turn.impact,
    data: buildAssistantMessageData({ responseData: visibleTurn.structuredData }),
    guardrails: {
      passed: guardrailResult.passed,
      error: guardrailResult.error,
      violations: guardrailResult.violations,
    },
    log_id: turn.logId ?? env.AI?.aiGatewayLogId,
    model,
    provider: params.provider,
    platform: params.platform,
    provenance: params.provenance,
    timestamp: Date.now(),
    mode: params.mode,
    finish_reason: visibleTurn.toolCalls.length > 0 ? "tool_calls" : "stop",
    refusal: visibleTurn.refusal ?? null,
    annotations: visibleTurn.annotations ?? null,
  });

  const derivedParts = buildMessageParts({
    role: "assistant",
    content: assistantMessage.content || visibleTurn.content,
    tool_calls: assistantMessage.tool_calls,
    data: assistantMessage.data,
    timestamp: assistantMessage.timestamp,
  });
  const parts = mergeMessageParts(visibleTurn.parts ?? [], derivedParts);

  const message: Message = {
    role: "assistant",
    content:
      typeof assistantMessage.content === "string" || Array.isArray(assistantMessage.content)
        ? assistantMessage.content
        : "",
    citations: assistantMessage.citations,
    log_id: assistantMessage.log_id ?? undefined,
    mode: assistantMessage.mode,
    id: assistantMessage.id,
    timestamp: assistantMessage.timestamp,
    model: assistantMessage.model,
    provider: params.provider,
    platform: assistantMessage.platform,
    provenance: params.provenance,
    usage: assistantMessage.usage,
    tool_calls: nonEmptyToolCallsOrNull(assistantMessage.tool_calls) ?? undefined,
    parts,
    data: assistantMessage.data || null,
    ...(turn.status ? { status: turn.status } : {}),
  };

  await params.conversationManager.add(completionId, message);

  const usageOutcome: UsageEmissionOutcome =
    params.provider === AGENT_HARNESS_PROVIDER
      ? "skipped"
      : await recordModelTurnUsage(
          createUsageRuntime({ env, repositories: context?.repositories }),
          {
            actor: params.conversationManager.creditActor(),
            usage: auditedUsage ?? null,
            rawUsage: turn.rawUsage,
            parts: turn.parts,
            structuredData: turn.structuredData,
            tier: turn.serviceTier,
            model,
            provider: params.provider,
            completionId,
            messageId: message.id,
            conversationId: completionId,
            runId: params.runId ?? null,
            runAttempt: params.runAttempt ?? null,
            provenance: params.provenance,
            delivery: params.usageDelivery,
          },
        );

  await params.conversationManager.releaseTurnReservation(usageReservationOutcome(usageOutcome));

  await sink.write(
    assistantMessageDoneEvent(
      {
        id: message.id ?? params.messageId,
        created: message.timestamp,
        model: message.model,
        provider: params.provider,
        platform: message.platform,
        provenance: params.provenance,
        nonce: generateId(),
        ...(!guardrailResult.passed || editedTurn.changed || signposted
          ? { content: visibleTurn.content }
          : {}),
        post_processing: {
          guardrails: assistantMessage.guardrails,
        },
        log_id: message.log_id,
        usage: message.usage,
        citations: message.citations,
        tool_calls: assistantMessage.tool_calls,
        status: message.status,
        data: message.data,
        parts,
      },
      assistantMessage.finish_reason ?? null,
    ),
  );
  await sink.write({ type: "response.content_part.done", item_id: message.id ?? params.messageId });

  return {
    message,
    guardrailsPassed: guardrailResult.passed,
    guardrailViolations: guardrailResult.violations,
  };
}

function signpostTurn(turn: TurnOutput): TurnOutput {
  const firstTextPart = turn.parts?.findIndex((part) => part.type === "text") ?? -1;

  return {
    ...turn,
    content: withCrisisSignpost(turn.content),
    ...(turn.parts
      ? {
          parts: turn.parts.map((part, index) =>
            index === firstTextPart && part.type === "text"
              ? { ...part, text: withCrisisSignpost(part.text) }
              : part,
          ),
        }
      : {}),
  };
}

async function validateOutput(params: FinaliseAssistantTurnParams): Promise<{
  passed: boolean;
  error: string;
  violations: unknown[];
}> {
  const images = (params.turn.parts ?? []).flatMap((part) =>
    part.type === "file" && part.url && part.mimeType?.startsWith("image/")
      ? [{ url: part.url }]
      : [],
  );
  const toolCalls = params.turn.toolCalls.length
    ? `\n\n[Tool calls]\n${JSON.stringify(params.turn.toolCalls)}`
    : "";
  const reasoning = params.turn.thinking ? `[Reasoning]\n${params.turn.thinking}\n\n` : "";
  const text = `${reasoning}[Response]\n${params.turn.content}${toolCalls}`;

  if (
    !params.turn.content &&
    !params.turn.thinking &&
    !params.turn.toolCalls.length &&
    !images.length
  ) {
    return { passed: true, error: "", violations: [] };
  }

  const guardrails = new Guardrails(params.env, params.context?.user, params.userSettings);
  const validation = await guardrails.validateOutput(
    {
      text,
      prompt: params.guardrailPrompt,
      ...(images.length > 0 ? { images } : {}),
    },
    params.context?.user?.id,
    params.completionId,
  );

  if (validation?.isValid) {
    return { passed: true, error: "", violations: [] };
  }

  return {
    passed: false,
    error: describeGuardrailBlock("output", validation?.reasons ?? [], {
      crisisSignpost: params.crisisSignpost,
    }),
    violations: validation?.violations || [],
  };
}

export function mergeMessageParts(
  streamedParts: MessagePart[],
  derivedParts?: MessagePart[],
): MessagePart[] | undefined {
  if (streamedParts.length === 0 && (!derivedParts || derivedParts.length === 0)) {
    return undefined;
  }

  const merged: MessagePart[] = [...streamedParts];

  if (!derivedParts || derivedParts.length === 0) {
    return merged;
  }

  let hasTextPart = merged.some((part) => part.type === "text");
  let hasReasoningPart = merged.some((part) => part.type === "reasoning");

  const seenToolUse = new Set(
    merged
      .filter(
        (part): part is Extract<MessagePart, { type: "tool_use" }> => part.type === "tool_use",
      )
      .map((part) => `${part.toolCallId || ""}:${part.name}`),
  );

  for (const part of derivedParts) {
    if (part.type === "text") {
      if (hasTextPart) {
        continue;
      }

      hasTextPart = true;
    }

    if (part.type === "reasoning") {
      if (hasReasoningPart) {
        continue;
      }

      hasReasoningPart = true;
    }

    if (part.type === "tool_use") {
      const key = `${part.toolCallId || ""}:${part.name}`;

      if (seenToolUse.has(key)) {
        continue;
      }

      seenToolUse.add(key);
    }

    merged.push(part);
  }

  return merged;
}

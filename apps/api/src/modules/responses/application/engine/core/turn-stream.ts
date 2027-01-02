import type { ExecutionContext } from "@cloudflare/workers-types";
import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { responseReceiptEvent, type ResponseEventInput } from "@ngriffin_uk/polychat-schemas";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { resolveTelemetryIdentity } from "~/infrastructure/telemetry";
import { closeComposioConnectorRun } from "~/modules/connectors/application/composio-run";
import type { ConversationManager } from "~/modules/conversations/application/manager";
import type {
  AgentLoopExecutionParams,
  AgentLoopExecutionResult,
} from "~/modules/responses/application/engine/agent/agent-loop";
import {
  recordTurnContinuityFinished,
  type TurnContinuityOutcome,
} from "~/modules/responses/application/engine/streaming/continuity-telemetry";
import {
  createChatSseStreamWriter,
  startChatStreamHeartbeat,
  type ChatEventSink,
  type ChatSseStreamWriter,
} from "~/modules/responses/application/engine/streaming/emitter";
import { writeTurnActivity } from "~/modules/responses/application/engine/streaming/turn-activity";
import {
  watchTurnCancellation,
  type TurnStopSignal,
} from "~/modules/responses/application/engine/streaming/turn-cancellation";
import type { ChatRunLifecycle } from "~/modules/responses/application/runs/lifecycle";
import { releaseTeammateComputerAgentLease } from "~/modules/teammates/application/computers";

const logger = getLogger({ prefix: "services/chat/core/turn-stream" });

export type TurnStreamParams = Omit<AgentLoopExecutionParams, "sink" | "emit"> & {
  executionCtx?: ExecutionContext;
  onTurnEnd?: () => Promise<void>;
  runLifecycle?: ChatRunLifecycle | null;
  preludeEvents?: ResponseEventInput[];
};

export interface TurnStreamRun {
  stream: ChatSseStreamWriter;
  stopSignal: TurnStopSignal;
}

function turnOutcome(
  status: AgentLoopExecutionResult["response"]["status"],
): TurnContinuityOutcome {
  switch (status) {
    case "pending":
      return "waiting";
    case "stopped":
      return "cancelled";
    case "incomplete":
      return "failed";
    default:
      return "completed";
  }
}

async function writeUsageLimits(
  sink: ChatEventSink,
  conversationManager: ConversationManager,
): Promise<void> {
  try {
    const usageLimits = await conversationManager.getUsageLimits();

    if (usageLimits) {
      await sink.write({ type: "response.usage_limits", usage_limits: usageLimits });
    }
  } catch (error) {
    logger.warn("Failed to write usage limits", { error });
  }
}

export function createTurnStream(
  params: TurnStreamParams,
  executeTurn: (turn: TurnStreamRun) => Promise<AgentLoopExecutionResult>,
): ReadableStream {
  const startedAtMs = Date.now();
  const stream = createChatSseStreamWriter({
    conversationId: params.completionId,
    responseId: params.runLifecycle?.run.id,
  });
  const closeRunResources = createRunResourceCloser(params);
  const stopHeartbeat = startChatStreamHeartbeat(stream);
  const runLifecycle = params.runLifecycle;
  const stopSignal = watchTurnCancellation({
    completionId: params.completionId,
    isRunCancellationRequested: runLifecycle
      ? () => runLifecycle.isCancellationRequested()
      : undefined,
  });

  const run = async () => {
    let outcome: TurnContinuityOutcome = "failed";
    let visibleStreamClosed = false;

    const closeVisibleStream = async () => {
      if (visibleStreamClosed) {
        return;
      }

      visibleStreamClosed = true;
      stopHeartbeat();

      try {
        await stream.writeDone();
        await stream.close();
      } catch (error) {
        logger.error("Failed to close the chat turn stream", { error });
      }
    };

    let turnReleased = false;

    const releaseTurn = async () => {
      if (turnReleased) {
        return;
      }

      turnReleased = true;
      stopHeartbeat();
      stopSignal.stop();
      await params.conversationManager.releaseTurnReservation();
      await closeRunResources();

      try {
        await params.onTurnEnd?.();
      } catch (error) {
        logger.error("Failed to finalise the turn", {
          error,
          completionId: params.completionId,
        });
      }
    };

    try {
      if (params.runLifecycle) {
        await stream.write(responseReceiptEvent(params.runLifecycle.receipt));
      }

      await writeTurnActivity(stream, { kind: "turn_started" });
      await stream.write({ type: "response.phase", phase: "init" });

      for (const prelude of params.preludeEvents ?? []) {
        await stream.write(prelude);
      }

      const usageLimitsWritten = writeUsageLimits(stream, params.conversationManager);

      const result = await executeTurn({ stream, stopSignal });

      await usageLimitsWritten;

      if (params.runLifecycle) {
        await params.runLifecycle.complete(result);
        await stream.write(responseReceiptEvent(params.runLifecycle.receipt));
      }

      outcome = turnOutcome(result.response.status);

      await writeTurnActivity(stream, { kind: "turn_finished", outcome });
      await stream.write({ type: "response.phase", phase: "done" });

      await closeVisibleStream();
      await releaseTurn();

      try {
        await result.postTurn?.();
      } catch (error) {
        logger.error("Failed to finish post-turn work", {
          error,
          completionId: params.completionId,
        });
      }
    } catch (error) {
      logger.error("Chat turn stream failed", { error, completionId: params.completionId });

      if (params.runLifecycle) {
        try {
          await params.runLifecycle.fail(error);
          await stream.write(responseReceiptEvent(params.runLifecycle.receipt));
        } catch (runError) {
          logger.error("Failed to record streamed run failure", {
            error: runError,
            runId: params.runLifecycle.run.id,
          });
        }
      }

      await writeTurnActivity(stream, {
        kind: "turn_finished",
        outcome: "failed",
        errorType: error instanceof AssistantError ? error.type : ErrorType.PROVIDER_ERROR,
      });
      await stream.write({
        type: "response.error",
        error: {
          message: error instanceof Error ? error.message : "Failed to complete the response",
        },
        code: error instanceof AssistantError ? error.type : ErrorType.PROVIDER_ERROR,
      });

      await closeVisibleStream();
    } finally {
      await releaseTurn();
      await closeVisibleStream();

      recordTurnContinuityFinished(
        {
          env: params.env,
          executionCtx: params.executionCtx,
          traceId: params.completionId,
          identity: resolveTelemetryIdentity(params.context),
        },
        {
          platform: params.platform,
          outcome,
          startedAtMs,
          finishedAtMs: Date.now(),
          stream: stream.getContinuitySnapshot(),
          cancellationObserved: stopSignal.wasCancellationObserved(),
        },
      );
    }
  };

  const running = run().catch(async (error) => {
    logger.error("Chat turn stream runner crashed", { error, completionId: params.completionId });
    stopHeartbeat();
    stopSignal.stop();
    await stream.abort(error);
  });

  params.executionCtx?.waitUntil(running);

  return stream.readable;
}

function createRunResourceCloser(params: {
  toolRequestContext: AgentLoopExecutionParams["toolRequestContext"];
}): () => Promise<void> {
  let closed: Promise<void> | undefined;

  return () => {
    const context = params.toolRequestContext.context;

    if (!context) {
      return Promise.resolve();
    }

    closed ??= (async () => {
      try {
        await closeComposioConnectorRun(context);
      } catch (error) {
        logger.error("Failed to close the connector run", { error });
      }

      const contextId = params.toolRequestContext.request?.teammate_context_id;

      if (contextId && context.executionRunId) {
        await releaseTeammateComputerAgentLease({
          context,
          contextId,
          runId: context.executionRunId,
        });
      }
    })();

    return closed;
  };
}

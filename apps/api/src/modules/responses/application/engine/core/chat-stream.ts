import type { AgentEvent } from "@ngriffin_uk/polychat-ai-agents";
import {
  isAgentExecutionMode,
  responseReceiptEvent,
  type ChatRunCommandReceipt,
} from "@ngriffin_uk/polychat-schemas";

import { runAgentLoop } from "~/modules/responses/application/engine/agent/agent-loop";
import { createChatSseStreamWriter } from "~/modules/responses/application/engine/streaming/emitter";
import { createChatContextPublisher } from "~/modules/responses/application/runs/context-state";
import { createPartialCheckpointSink } from "~/modules/responses/application/runs/partial-checkpoint";
import { createChatRetryStatePublisher } from "~/modules/responses/application/runs/retry-state";

import { createTurnStream, type TurnStreamParams } from "./turn-stream";

export function createChatRunReceiptStream(receipt: ChatRunCommandReceipt): ReadableStream {
  const stream = createChatSseStreamWriter({
    conversationId: receipt.run.conversationId,
    responseId: receipt.run.id,
  });

  void (async () => {
    try {
      await stream.write(responseReceiptEvent(receipt));
      await stream.writeDone();
      await stream.close();
    } catch (error) {
      await stream.abort(error);
    }
  })();

  return stream.readable;
}

export function createChatTurnStream(params: TurnStreamParams): ReadableStream {
  const { runLifecycle } = params;

  return createTurnStream(params, ({ stream, stopSignal }) =>
    runAgentLoop({
      ...params,
      sink: runLifecycle
        ? createPartialCheckpointSink(stream, (content) =>
            runLifecycle.checkpointPartialContent(content),
          )
        : stream,
      shouldStop: stopSignal.shouldStop,
      signal: stopSignal.signal,
      onRetryState: createChatRetryStatePublisher({ sink: stream, runLifecycle }),
      onContextSnapshot:
        createChatContextPublisher({ sink: stream, runLifecycle }) ?? params.onContextSnapshot,
      emit: isAgentExecutionMode(params.mode)
        ? async (event: AgentEvent) => {
            await stream.write({ type: "response.agent_event", event: { ...event } });
          }
        : undefined,
    }),
  );
}

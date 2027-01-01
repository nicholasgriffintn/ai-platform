import { isRecord } from "@ngriffin_uk/polychat-utility-core";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";

import type { Message } from "../../../types/index.js";

export interface ToolCallBlock {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export interface ToolTurnFormat {
  readBlocks: (content: unknown) => unknown[];
  readCallId: (block: unknown) => string | undefined;
  readResultId: (block: unknown) => string | undefined;
  isReasoning: (block: unknown) => boolean;
}

interface Turn {
  role: Message["role"];
  blocks: unknown[];
}

function readToolInput(value: unknown): Record<string, unknown> {
  const input = typeof value === "string" ? safeParseJson(value) : value;

  return isRecord(input) ? input : {};
}

export function readAssistantToolCalls(message: Message): ToolCallBlock[] {
  if (message.role !== "assistant" || !Array.isArray(message.tool_calls)) {
    return [];
  }

  return message.tool_calls.flatMap((toolCall) => {
    const name = toolCall.function?.name;

    return toolCall.id && name
      ? [{ id: toolCall.id, name, input: readToolInput(toolCall.function?.arguments) }]
      : [];
  });
}

export function readToolResultCall(message: Message): ToolCallBlock | null {
  return message.tool_call_id
    ? {
        id: message.tool_call_id,
        name: message.name || "unknown",
        input: readToolInput(message.tool_call_arguments),
      }
    : null;
}

function pairToolTurns(messages: Message[], format: ToolTurnFormat): Turn[] {
  const turns: Turn[] = [];
  let assistantTurn: Turn | undefined;
  let answeredIds = new Set<string>();

  const dropUnansweredCalls = () => {
    if (!assistantTurn) {
      return;
    }

    assistantTurn.blocks = assistantTurn.blocks.filter((block) => {
      const callId = format.readCallId(block);

      return callId === undefined || answeredIds.has(callId);
    });
  };

  for (const message of messages) {
    const turn: Turn = { role: message.role, blocks: format.readBlocks(message.content) };

    if (turn.role === "assistant") {
      const callId = turn.blocks.length === 1 ? format.readCallId(turn.blocks[0]) : undefined;

      if (
        callId !== undefined &&
        assistantTurn?.blocks.some((block) => format.readCallId(block) === callId)
      ) {
        continue;
      }

      dropUnansweredCalls();
      assistantTurn = turn;
      answeredIds = new Set();
    }

    for (const block of turn.blocks) {
      const resultId = format.readResultId(block);

      if (resultId !== undefined) {
        answeredIds.add(resultId);
      }
    }

    turns.push(turn);
  }

  dropUnansweredCalls();

  return turns.filter((turn) => turn.blocks.some((block) => !format.isReasoning(block)));
}

export function alignToolTurns(messages: Message[], format: ToolTurnFormat): Turn[] {
  const aligned: Turn[] = [];

  for (const turn of pairToolTurns(messages, format)) {
    const previous = aligned.at(-1);

    if (previous?.role === turn.role) {
      previous.blocks.push(...turn.blocks);
    } else {
      aligned.push({ role: turn.role, blocks: [...turn.blocks] });
    }
  }

  return aligned.map(({ role, blocks }) => {
    const isResult = (block: unknown) => format.readResultId(block) !== undefined;

    return {
      role,
      blocks: [...blocks.filter(isResult), ...blocks.filter((block) => !isResult(block))],
    };
  });
}

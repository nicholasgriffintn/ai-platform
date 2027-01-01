import type { ToolCallContent, ToolCallUpdate, ToolKind } from "@agentclientprotocol/sdk/unstable";
import type { AgentItem } from "@ngriffin_uk/polychat-schemas";
import { isRecord } from "@ngriffin_uk/polychat-utility-core";

const OUTPUT_LIMIT = 20_000;
const DETAIL_LIMIT = 8000;
const MAX_PATHS = 200;

export function isFileChange(kind: ToolKind | null | undefined): boolean {
  return kind === "edit" || kind === "delete" || kind === "move";
}

function readCommandInput(toolCall: ToolCallUpdate): string | null {
  const command = isRecord(toolCall.rawInput) ? toolCall.rawInput.command : null;

  if (typeof command === "string") {
    return command;
  }

  return Array.isArray(command) ? command.join(" ") : null;
}

export function readCommand(toolCall: ToolCallUpdate): string | null {
  return toolCall.kind === "execute" ? (readCommandInput(toolCall) ?? toolCall.title ?? "") : null;
}

function readTerminalDelta(toolCall: ToolCallUpdate): string {
  const delta = toolCall._meta?.terminal_output_delta;

  return isRecord(delta) && typeof delta.data === "string" ? delta.data : "";
}

function readText(content: readonly ToolCallContent[] | null | undefined): string {
  return (content ?? [])
    .flatMap((part) =>
      part.type === "content" && part.content.type === "text" ? [part.content.text] : [],
    )
    .join("\n");
}

export function describeToolCall(toolCall: ToolCallUpdate): string | null {
  const text = readText(toolCall.content);

  if (text) {
    return text;
  }

  return isRecord(toolCall.rawInput) && Object.keys(toolCall.rawInput).length > 0
    ? JSON.stringify(toolCall.rawInput)
    : null;
}

function readPaths(toolCall: ToolCallUpdate): string[] {
  const paths = [
    ...(toolCall.locations ?? []).map((location) => location.path),
    ...(toolCall.content ?? []).flatMap((part) => (part.type === "diff" ? [part.path] : [])),
  ];

  return [...new Set(paths)].slice(0, MAX_PATHS);
}

function readBody(toolCall: ToolCallUpdate, output: string): AgentItem["body"] {
  const command = readCommand(toolCall);

  if (command !== null) {
    return { kind: "command", command, output: output.slice(0, OUTPUT_LIMIT) };
  }

  if (isFileChange(toolCall.kind)) {
    return { kind: "file_change", paths: readPaths(toolCall) };
  }

  return {
    kind: "tool",
    name: toolCall.name ?? toolCall.title ?? "tool",
    detail: describeToolCall(toolCall)?.slice(0, DETAIL_LIMIT) ?? null,
  };
}

function withoutEmptyFields(update: ToolCallUpdate): ToolCallUpdate {
  const { toolCallId, ...fields } = update;

  return {
    ...Object.fromEntries(
      Object.entries(fields).filter(([, value]) => value !== undefined && value !== null),
    ),
    toolCallId,
  };
}

function isStillPreparing(toolCall: ToolCallUpdate): boolean {
  if (toolCall.status !== "pending") {
    return false;
  }

  return toolCall.kind === "execute"
    ? readCommandInput(toolCall) === null
    : !isRecord(toolCall.rawInput) || Object.keys(toolCall.rawInput).length === 0;
}

export function createToolCallTracker() {
  const calls = new Map<string, { call: ToolCallUpdate; output: string }>();

  return {
    apply(update: ToolCallUpdate): AgentItem | null {
      const previous = calls.get(update.toolCallId);
      const call = { ...previous?.call, ...withoutEmptyFields(update) };
      const output = (previous?.output ?? "") + readTerminalDelta(update);

      if (call.status === "completed" || call.status === "failed") {
        calls.delete(call.toolCallId);

        return {
          id: call.toolCallId,
          status: call.status,
          body: readBody(call, output || readText(call.content)),
        };
      }

      calls.set(call.toolCallId, { call, output });

      return isStillPreparing(call)
        ? null
        : { id: call.toolCallId, status: "running", body: readBody(call, output) };
    },
    clear() {
      calls.clear();
    },
  };
}

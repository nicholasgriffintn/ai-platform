import { describe, expect, it } from "vitest";

import { formatMessages } from "../../../messages.js";
import type { Message } from "../../../types/index.js";
import { anthropicCompatibleAdapter } from "./anthropic.js";
import { bedrockAdapter } from "./bedrock.js";

const toolCall = (id: string) => ({
  id,
  type: "function" as const,
  function: { name: "lookup", arguments: '{"q":"x"}' },
});
const toolResult = (id: string): Message => ({
  role: "tool",
  name: "lookup",
  content: "found",
  tool_call_id: id,
  tool_call_arguments: '{"q":"x"}',
});
const text = "[Tool Response: lookup] found";

describe("tool call history", () => {
  const history: Message[] = [
    { role: "user", content: "Look it up" },
    {
      role: "assistant",
      content: [{ type: "thinking", thinking: "Use the tool", signature: "sig" }],
      tool_calls: [toolCall("a"), toolCall("b"), toolCall("unanswered")],
    },
    toolResult("a"),
    toolResult("b"),
    { role: "user", content: "Thanks" },
  ];

  it("keeps Bedrock reasoning with its calls and answers every call in one user turn", () => {
    const toolUse = (toolUseId: string) => ({
      toolUse: { toolUseId, name: "lookup", input: { q: "x" } },
    });
    const result = (toolUseId: string) => ({
      toolResult: { toolUseId, content: [{ type: "text", text }] },
    });

    expect(formatMessages({ name: "bedrock", adapter: bedrockAdapter }, history).slice(1)).toEqual([
      {
        role: "assistant",
        content: [
          { reasoningContent: { reasoningText: { text: "Use the tool", signature: "sig" } } },
          toolUse("a"),
          toolUse("b"),
        ],
      },
      { role: "user", content: [result("a"), result("b"), { type: "text", text: "Thanks" }] },
    ]);
  });

  it("restores the call for a result whose assistant turn is missing", () => {
    expect(
      formatMessages({ name: "kimi-for-coding", adapter: anthropicCompatibleAdapter }, [
        toolResult("a"),
      ]),
    ).toMatchObject([
      { role: "assistant", content: [{ type: "tool_use", id: "a", input: { q: "x" } }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "a", content: text }] },
    ]);
  });
});

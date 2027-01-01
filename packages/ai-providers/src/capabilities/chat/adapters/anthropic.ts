import { isRecord } from "@ngriffin_uk/polychat-utility-core";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";

import type { ChatAdapter } from "../../../formatter/adapter.js";
import {
  formatSelectionText,
  readDataUrlData,
  readDataUrlMimeType,
} from "../../../formatter/content-parts.js";
import type { ContentType, Message, MessageContent } from "../../../types/index.js";
import {
  alignToolTurns,
  readAssistantToolCalls,
  readToolResultCall,
  type ToolCallBlock,
  type ToolTurnFormat,
} from "./tool-turns.js";

function isEmptyAnthropicBlock(block: unknown): boolean {
  if (typeof block === "string") {
    return block.trim() === "";
  }

  if (!isRecord(block) || block.type !== "text") {
    return false;
  }

  return typeof block.text !== "string" || block.text.trim() === "";
}

function buildAnthropicContent(content: any): any {
  if (typeof content === "string") {
    return content.trim() === "" ? undefined : [createAnthropicTextBlock(content)];
  }

  if (!Array.isArray(content)) {
    return content;
  }

  const blocks = content
    .filter((block) => !isEmptyAnthropicBlock(block))
    .map((block) =>
      typeof block === "string"
        ? { type: "text", text: block }
        : (block as Record<string, unknown>),
    );

  if (blocks.length === 0) {
    return undefined;
  }

  const lastBlock = blocks[blocks.length - 1];

  if (!lastBlock || typeof lastBlock !== "object") {
    return blocks;
  }

  return [...blocks.slice(0, -1), addAnthropicCacheControl(lastBlock)];
}

function createAnthropicTextBlock(text: string): Record<string, unknown> {
  return addAnthropicCacheControl({
    type: "text",
    text,
  });
}

function addAnthropicCacheControl(block: Record<string, unknown>): Record<string, unknown> {
  if (block.type === "text" && block.text === "") {
    return block;
  }

  return {
    ...block,
    cache_control: { type: "ephemeral" },
  };
}

function formatAnthropicContent(item: MessageContent): any {
  if (item.type === "text") {
    if (!item.text) {
      return null;
    }

    return {
      type: "text",
      text: item.text,
    };
  }

  if (item.type === "image_url" && item.image_url?.url) {
    if (item.image_url.url.startsWith("data:")) {
      return {
        type: "image",
        source: {
          type: "base64",
          media_type: readDataUrlMimeType(item.image_url.url),
          data: readDataUrlData(item.image_url.url),
        },
      };
    }

    return {
      type: "image",
      source: {
        type: "url",
        url: item.image_url.url,
      },
    };
  }

  if (item.type === "document_url" && item.document_url?.url) {
    if (item.document_url.url.startsWith("data:")) {
      return {
        type: "document",
        source: {
          type: "base64",
          media_type: readDataUrlMimeType(item.document_url.url),
          data: readDataUrlData(item.document_url.url),
        },
      };
    }

    return {
      type: "document",
      source: {
        type: "url",
        url: item.document_url.url,
      },
    };
  }

  if (item.type === "markdown_document") {
    return null;
  }

  if (item.type === "selection" && item.selection) {
    return createAnthropicTextBlock(formatSelectionText(item.selection));
  }

  if (item.type === "thinking") {
    return null;
  }

  return item;
}

function formatAnthropicContentParts(content: MessageContent[]) {
  return content.map(formatAnthropicContent).filter((item) => item !== null);
}

function formatAnthropicToolResult(
  message: Message,
  text: string,
  images: MessageContent[],
): Message[] {
  const input =
    typeof message.tool_call_arguments === "string"
      ? (safeParseJson<Record<string, unknown>>(message.tool_call_arguments) ?? undefined)
      : message.tool_call_arguments;
  const imageBlocks = formatAnthropicContentParts(images);

  return [
    {
      role: "assistant",
      content: [
        {
          type: "tool_use" as ContentType,
          id: message.tool_call_id,
          name: message.name || "",
          input,
        },
      ],
    },
    {
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: message.tool_call_id,
          content: imageBlocks.length > 0 ? [createAnthropicTextBlock(text), ...imageBlocks] : text,
        },
      ],
    },
  ];
}

export function formatAnthropicResponse(data: any): any {
  if (!data.content) {
    return { ...data, response: "" };
  }

  const textContent = data.content
    .filter((content: any) => content.type === "text" && content.text)
    .map((content: any) => content.text)
    .join(" ");

  const toolCalls = data.content
    .filter((content: any) => content.type === "tool_use" && content.id && content.name)
    .map((content: any) => ({
      id: content.id,
      type: "function",
      function: { name: content.name, arguments: JSON.stringify(content.input ?? {}) },
    }));

  const thinkingContent = data.content.find(
    (content: any) => content.type === "thinking" && content.thinking,
  );

  return {
    ...data,
    response: textContent,
    thinking: thinkingContent?.thinking || "",
    signature: thinkingContent?.signature || "",
    ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
  };
}

export const anthropicAdapter: ChatAdapter = {
  formatContent: formatAnthropicContentParts,
  formatMessage(message, content) {
    const formattedContent = buildAnthropicContent(content);

    return formattedContent === undefined
      ? null
      : { role: message.role, content: formattedContent };
  },
  formatToolResult: formatAnthropicToolResult,
  formatSystemPrompt: () => null,
  formatResponse: formatAnthropicResponse,
};

function isThinkingBlock(block: unknown): boolean {
  return isRecord(block) && block.type === "thinking";
}

function readBlockId(block: unknown, type: string, key: string): string | undefined {
  const id = isRecord(block) && block.type === type ? block[key] : undefined;

  return typeof id === "string" ? id : undefined;
}

const anthropicToolTurns: ToolTurnFormat = {
  readBlocks: (content) => {
    const blocks = typeof content === "string" ? [{ type: "text", text: content }] : content;

    return Array.isArray(blocks) ? blocks.filter((block) => !isEmptyAnthropicBlock(block)) : [];
  },
  readCallId: (block) => readBlockId(block, "tool_use", "id"),
  readResultId: (block) => readBlockId(block, "tool_result", "tool_use_id"),
  isReasoning: isThinkingBlock,
};

function toToolUseBlock(call: ToolCallBlock) {
  return { type: "tool_use", ...call };
}

function formatReplayedContent(content: MessageContent[]) {
  return content.flatMap((item) =>
    item.type === "thinking" && item.thinking
      ? [{ type: "thinking", thinking: item.thinking, signature: item.signature ?? "" }]
      : formatAnthropicContentParts([item]),
  );
}

function cacheLastBlock(blocks: unknown[]): unknown[] {
  const lastBlock = blocks.at(-1);

  return isRecord(lastBlock) && !isThinkingBlock(lastBlock)
    ? [...blocks.slice(0, -1), addAnthropicCacheControl(lastBlock)]
    : blocks;
}

export const anthropicCompatibleAdapter: ChatAdapter = {
  formatContent: formatReplayedContent,
  formatMessage: (message, content) => ({
    role: message.role,
    content: [
      ...anthropicToolTurns.readBlocks(content),
      ...readAssistantToolCalls(message).map(toToolUseBlock),
    ],
  }),
  formatToolResult(message, text, images) {
    const call = readToolResultCall(message);

    if (!call) {
      return [];
    }

    return [
      { role: "assistant", content: [toToolUseBlock(call)] },
      {
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: call.id,
            content: images.length
              ? [{ type: "text", text }, ...formatAnthropicContentParts(images)]
              : text,
          },
        ],
      },
    ];
  },
  formatSystemPrompt: () => null,
  alignMessages: (messages) =>
    alignToolTurns(messages, anthropicToolTurns).map(({ role, blocks }) => ({
      role,
      content: cacheLastBlock(blocks),
    })),
  formatResponse: formatAnthropicResponse,
};

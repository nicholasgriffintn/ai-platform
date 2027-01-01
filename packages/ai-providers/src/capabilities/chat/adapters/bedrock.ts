import { isRecord } from "@ngriffin_uk/polychat-utility-core";
import { base64ToBuffer } from "@ngriffin_uk/polychat-utility-server/base64";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { ChatAdapter, ResponseFormatOptions } from "../../../formatter/adapter.js";
import { formatSelectionText } from "../../../formatter/content-parts.js";
import { getGeneratedMediaContext, getModalityState } from "../../../formatter/response-media.js";
import { persistGeneratedAsset } from "../../../generated-media.js";
import type { MessageContent } from "../../../types/index.js";
import {
  alignToolTurns,
  readAssistantToolCalls,
  readToolResultCall,
  type ToolCallBlock,
  type ToolTurnFormat,
} from "./tool-turns.js";

function formatBedrockContent(item: MessageContent): any {
  if (item.type === "text") {
    return { type: "text", text: item.text };
  }

  if (typeof item === "string") {
    return { type: "text", text: item };
  }

  if (item.type === "markdown_document") {
    return null;
  }

  if (item.type === "selection" && item.selection) {
    return { type: "text", text: formatSelectionText(item.selection) };
  }

  if (item.type === "thinking") {
    return item.thinking && item.signature
      ? { reasoningContent: { reasoningText: { text: item.thinking, signature: item.signature } } }
      : null;
  }

  return item;
}

function readBedrockMessage(content: any[]) {
  const reasoning = content.find((block) => block.reasoningContent?.reasoningText)?.reasoningContent
    .reasoningText;
  const toolCalls = content
    .filter((block) => block.toolUse?.toolUseId && block.toolUse.name)
    .map(({ toolUse }) => ({
      id: toolUse.toolUseId,
      type: "function",
      function: { name: toolUse.name, arguments: JSON.stringify(toolUse.input ?? {}) },
    }));

  return {
    response: content
      .map((block) => block.text)
      .filter(Boolean)
      .join("\n"),
    ...(reasoning?.text ? { thinking: reasoning.text, signature: reasoning.signature ?? "" } : {}),
    ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
  };
}

async function formatBedrockResponse(data: any, options: ResponseFormatOptions = {}): Promise<any> {
  const modalityState = getModalityState(options.modalities);
  const isImageType = modalityState.producesImages && !modalityState.producesText;
  const isVideoType = modalityState.producesVideo && !modalityState.producesText;

  if (isVideoType) {
    return { ...data, response: data };
  }

  if (isImageType) {
    const images = data.images;

    if (!images || !Array.isArray(images) || images.length === 0) {
      throw new AssistantError("No images returned from Bedrock", ErrorType.PROVIDER_ERROR);
    }

    const image = images[0];

    const imageBytes = base64ToBuffer(
      typeof image === "string" ? image.replace(/^data:image\/\w+;base64,/, "") : image,
    );
    const storedImage = await persistGeneratedAsset({
      mediaContext: getGeneratedMediaContext(options),
      extension: "png",
      data: imageBytes,
      mimeType: "image/png",
      filename: "image.png",
    });

    return {
      ...data,
      response: [
        {
          type: "image_url",
          image_url: { url: storedImage.url },
        },
      ],
      data: {
        outputId: storedImage.outputId,
        url: storedImage.url,
        key: storedImage.key,
      },
    };
  }

  if (Array.isArray(data.output?.message?.content)) {
    return { ...data, ...readBedrockMessage(data.output.message.content) };
  }

  if (data.delta?.text) {
    return { ...data, response: data.delta.text };
  }

  if (typeof data.message === "string") {
    return { ...data, response: data.message };
  }

  return { ...data, response: "" };
}

function isBlankText(block: unknown): boolean {
  return (
    isRecord(block) &&
    block.type === "text" &&
    (typeof block.text !== "string" || block.text.trim() === "")
  );
}

function readToolUseId(block: unknown, key: "toolUse" | "toolResult"): string | undefined {
  const tool = isRecord(block) ? block[key] : undefined;

  return isRecord(tool) && typeof tool.toolUseId === "string" ? tool.toolUseId : undefined;
}

const bedrockToolTurns: ToolTurnFormat = {
  readBlocks: (content) => {
    const blocks = typeof content === "string" ? [{ type: "text", text: content }] : content;

    return Array.isArray(blocks) ? blocks.filter((block) => !isBlankText(block)) : [];
  },
  readCallId: (block) => readToolUseId(block, "toolUse"),
  readResultId: (block) => readToolUseId(block, "toolResult"),
  isReasoning: (block) => isRecord(block) && "reasoningContent" in block,
};

function toToolUseBlock({ id, name, input }: ToolCallBlock) {
  return { toolUse: { toolUseId: id, name, input } };
}

export const bedrockAdapter: ChatAdapter = {
  formatContent: (content) => content.map(formatBedrockContent).filter((item) => item !== null),
  formatMessage: (message, content) => ({
    role: message.role,
    content: [
      ...bedrockToolTurns.readBlocks(content),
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
          { toolResult: { toolUseId: call.id, content: [{ type: "text", text }, ...images] } },
        ],
      },
    ];
  },
  formatSystemPrompt: () => null,
  alignMessages: (messages) =>
    alignToolTurns(messages, bedrockToolTurns).map(({ role, blocks }) => ({
      role,
      content: blocks,
    })),
  formatResponse: formatBedrockResponse,
};

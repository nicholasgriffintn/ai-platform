import type { ChatAdapter, ResponseFormatOptions } from "../../../formatter/adapter.js";
import { formatSelectionPart, toTextSystemMessage } from "../../../formatter/content-parts.js";
import { getGeneratedMediaContext, getModalityState } from "../../../formatter/response-media.js";
import { persistEncodedMedia } from "../../../generated-media.js";
import type { Message, MessageContent } from "../../../types/index.js";
import { preprocessQwQResponse } from "../../../unterminated-thinking.js";
import { formatOpenAIResponse } from "./openai.js";

function alignWorkersContent(messages: Message[]): Message[] {
  if (!messages.some((message) => Array.isArray(message.content))) {
    return messages;
  }

  return messages.map((message) =>
    typeof message.content === "string"
      ? {
          ...message,
          content: message.content ? [{ type: "text", text: message.content }] : [],
        }
      : message,
  );
}

function formatWorkersContent(content: MessageContent[]): string | MessageContent[] {
  const parts = content
    .map(formatSelectionPart)
    .filter((item) => item.type === "text" || item.type === "image_url");

  return parts.some((item) => item.type === "image_url")
    ? parts
    : parts.map((item) => item.text ?? "").join("\n");
}

async function formatWorkersResponse(data: any, options: ResponseFormatOptions = {}): Promise<any> {
  const modalityState = getModalityState(options.modalities);
  const isImageType = modalityState.producesImages && !modalityState.producesText;
  const isAudioType = modalityState.producesAudio && !modalityState.producesText;

  for (const [kind, isOnlyOutput] of [
    ["image", isImageType],
    ["audio", isAudioType],
  ] as const) {
    const media = typeof data === "string" ? data : data[kind];

    if (isOnlyOutput && media) {
      const stored = await persistEncodedMedia(getGeneratedMediaContext(options), kind, media);

      return typeof data === "string" ? stored : { ...data, ...stored };
    }
  }

  if (Array.isArray(data.choices)) {
    return formatOpenAIResponse(data, options);
  }

  let textContent = "";

  if (data.response) {
    textContent = data.response;
  } else {
    textContent = data.result || "";
  }

  const processedTextContent = !options.is_streaming
    ? preprocessQwQResponse(textContent, options.model || data.model || "")
    : textContent;

  return { ...data, response: processedTextContent };
}

export const workersAdapter: ChatAdapter = {
  formatContent: formatWorkersContent,
  formatSystemPrompt: toTextSystemMessage,
  alignMessages: alignWorkersContent,
  formatResponse: formatWorkersResponse,
};

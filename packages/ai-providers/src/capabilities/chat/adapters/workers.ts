import { base64ToBuffer } from "@ngriffin_uk/polychat-utility-server/base64";

import type { ChatAdapter, ResponseFormatOptions } from "../../../formatter/adapter.js";
import { formatSelectionPart, toTextSystemMessage } from "../../../formatter/content-parts.js";
import { getGeneratedMediaContext, getModalityState } from "../../../formatter/response-media.js";
import { persistGeneratedAsset } from "../../../generated-media.js";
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

  if (isImageType && (data.image || typeof data === "string")) {
    const imageContent = data.image || data;

    const imageBytes = base64ToBuffer(
      typeof imageContent === "string"
        ? imageContent.replace(/^data:image\/\w+;base64,/, "")
        : imageContent,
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
        url: storedImage.url,
        key: storedImage.key,
        outputId: storedImage.outputId,
      },
    };
  }

  if (isAudioType && (data.audio || typeof data === "string")) {
    const audioContent = data.audio || data;

    const audioBytes = base64ToBuffer(
      typeof audioContent === "string"
        ? audioContent.replace(/^data:audio\/\w+;base64,/, "")
        : audioContent,
    );
    const storedAudio = await persistGeneratedAsset({
      mediaContext: getGeneratedMediaContext(options),
      extension: "mp3",
      data: audioBytes,
      mimeType: "audio/mpeg",
      filename: "audio.mp3",
    });

    return {
      ...data,
      response: [
        {
          type: "audio_url",
          audio_url: { url: storedAudio.url },
        },
      ],
      data: {
        url: storedAudio.url,
        key: storedAudio.key,
        outputId: storedAudio.outputId,
      },
    };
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

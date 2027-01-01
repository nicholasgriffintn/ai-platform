import { HOSTED_MCP_APPROVAL_TOOL_NAME } from "@ngriffin_uk/polychat-schemas";
import { isRecord } from "@ngriffin_uk/polychat-utility-core";
import { base64ToBuffer } from "@ngriffin_uk/polychat-utility-server/base64";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { ChatAdapter, ResponseFormatOptions } from "../../../formatter/adapter.js";
import { extractReasoningContentBlocks } from "../../../formatter/content-blocks.js";
import {
  formatSelectionText,
  readDataUrlData,
  readDataUrlMimeType,
  toTextSystemMessage,
} from "../../../formatter/content-parts.js";
import { getGeneratedMediaContext, getModalityState } from "../../../formatter/response-media.js";
import {
  persistBase64GeneratedImages,
  persistGeneratedAsset,
  persistRemoteGeneratedAssets,
} from "../../../generated-media.js";
import { buildOpenAIResponseOutputParts } from "../../../openai-response-parts.js";
import type { MessageContent } from "../../../types/index.js";
import { preprocessQwQResponse } from "../../../unterminated-thinking.js";
import { readGoogleThoughtSignature } from "../../../utils/googleThoughtSignatures.js";
import { fromPerplexityAgentToolName } from "../../../utils/perplexityAgentToolNames.js";

function formatOpenAIChatContent(item: MessageContent): MessageContent {
  if (item.type === "audio_url" && item.audio_url?.url.startsWith("data:")) {
    const mimeType = readDataUrlMimeType(item.audio_url.url);

    return {
      type: "input_audio",
      input_audio: {
        data: readDataUrlData(item.audio_url.url),
        format: mimeType === "audio/wav" || mimeType === "audio/x-wav" ? "wav" : "mp3",
      },
    };
  }

  if (item.type === "selection" && item.selection) {
    return {
      type: "text",
      text: formatSelectionText(item.selection),
    };
  }

  return item;
}

function getAudioContentType(format: string): string {
  const contentTypes: Record<string, string> = {
    wav: "audio/wav",
    mp3: "audio/mpeg",
    m4a: "audio/mp4",
    ogg: "audio/ogg",
    flac: "audio/flac",
  };

  return contentTypes[format] || "audio/mpeg";
}

async function persistOpenAIMessageAudio(
  audio: Record<string, unknown>,
  options: ResponseFormatOptions,
): Promise<{ key?: string; url: string; format: string }> {
  const audioData = audio.data;

  if (typeof audioData !== "string" || !audioData) {
    throw new AssistantError(
      "OpenAI audio response did not include audio data",
      ErrorType.PROVIDER_ERROR,
    );
  }

  const format = typeof audio.format === "string" ? audio.format : "mp3";
  const contentType = getAudioContentType(format);

  const storedAudio = await persistGeneratedAsset({
    mediaContext: getGeneratedMediaContext(options),
    extension: format,
    data: base64ToBuffer(audioData),
    mimeType: contentType,
    filename: `audio.${format}`,
  });

  return {
    key: storedAudio.key,
    format,
    url: storedAudio.url,
  };
}

async function formatOpenAIMessageAudio(
  data: any,
  message: any,
  textContent: string,
  options: ResponseFormatOptions,
): Promise<any> {
  if (!message?.audio || typeof message.audio !== "object") {
    return undefined;
  }

  const audio = message.audio as Record<string, unknown>;

  if (typeof audio.data !== "string" || !audio.data) {
    return undefined;
  }

  const persisted = await persistOpenAIMessageAudio(audio, options);
  const transcript =
    typeof audio.transcript === "string" && audio.transcript ? audio.transcript : textContent;
  const response = [
    ...(transcript ? [{ type: "text" as const, text: transcript }] : []),
    {
      type: "audio_url" as const,
      audio_url: { url: persisted.url },
    },
  ];
  const { data: _audioData, ...safeAudio } = audio;

  return {
    ...data,
    ...message,
    response,
    data: {
      ...data.data,
      audio: {
        ...safeAudio,
        ...persisted,
        transcript,
      },
    },
  };
}

export async function formatOpenAIResponse(
  data: any,
  options: ResponseFormatOptions,
): Promise<any> {
  if (data.object === "response" || Array.isArray(data.output)) {
    const outputText =
      typeof data.output_text === "string"
        ? data.output_text
        : extractOpenAIResponsesText(data.output);
    const base64Images = extractOpenAIResponsesImages(data.output);
    const annotations = extractOpenAIResponsesAnnotations(data.output);
    const toolCalls = extractOpenAIResponsesToolCalls(data.output);
    const parts = buildOpenAIResponseOutputParts(data.output, Date.now());
    const thinking = parts
      .filter((part) => part.type === "reasoning")
      .map((part) => part.text)
      .join("\n");
    const processedTextContent = !options.is_streaming
      ? preprocessQwQResponse(outputText, options.model || data.model || "")
      : outputText;

    if (base64Images.length) {
      const uploads = await persistBase64GeneratedImages(
        getGeneratedMediaContext(options),
        base64Images,
      );
      const imagesContent = uploads.urls.map((url) => ({
        type: "image_url",
        image_url: { url },
      }));

      return {
        ...data,
        response: imagesContent,
        ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
        ...(thinking ? { thinking } : {}),
        ...(parts.length ? { parts } : {}),
        annotations,
        data: {
          openai_response_id: data.id,
          output: sanitiseOpenAIResponsesOutput(data.output),
          assets: uploads.metadata,
        },
      };
    }

    return {
      ...data,
      response: processedTextContent,
      ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
      ...(thinking ? { thinking } : {}),
      ...(parts.length ? { parts } : {}),
      annotations,
      data: {
        ...data.data,
        openai_response_id: data.id,
        output: data.output,
      },
    };
  }

  const modalityState = getModalityState(options.modalities);
  const isImageType = modalityState.producesImages && !modalityState.producesText;

  if (isImageType && Array.isArray(data.data)) {
    const imageData: Array<{ url?: string; b64_json?: string; revised_prompt?: string }> =
      Array.isArray(data.data) ? data.data.filter(isRecord) : [];
    const dataImageUrls = imageData
      .map((item) => item.url)
      .filter((value): value is string => typeof value === "string" && !!value);
    const base64Images = imageData
      .map((item) => item.b64_json)
      .filter((value): value is string => typeof value === "string" && !!value);
    const revisedPrompt =
      data.revised_prompt || imageData.find((item) => item.revised_prompt)?.revised_prompt;

    const assets: Array<{
      key: string;
      url: string;
      originalUrl?: string;
      source?: "base64";
    }> = [];

    let imageUrls: string[] = [];

    if (dataImageUrls.length) {
      const uploads = await persistRemoteGeneratedAssets({
        mediaContext: getGeneratedMediaContext(options),
        urls: dataImageUrls,
        fallback: {
          extension: "png",
          contentType: "image/png",
        },
      });

      imageUrls = uploads.urls;
      assets.push(...uploads.metadata);
    }

    if (base64Images.length) {
      const uploads = await persistBase64GeneratedImages(
        getGeneratedMediaContext(options),
        base64Images,
      );

      imageUrls = [...imageUrls, ...uploads.urls];
      assets.push(...uploads.metadata);
    }

    if (!imageUrls.length) {
      return { ...data, response: [] };
    }

    const imagesContent = imageUrls.map((url) => ({
      type: "image_url",
      image_url: { url },
    }));

    const sanitizedData =
      revisedPrompt || assets.length
        ? {
            ...(revisedPrompt ? { revised_prompt: revisedPrompt } : {}),
            ...(assets.length ? { assets } : {}),
          }
        : undefined;

    const { data: _rawData, ...rest } = data;
    const result: any = { ...rest, response: imagesContent };

    if (sanitizedData) {
      result.data = sanitizedData;
    }

    return result;
  }

  const message = data.choices?.[0]?.message;
  const textCompletion = data.choices?.[0]?.text;

  if (!message && typeof textCompletion === "string") {
    const processedTextCompletion = !options.is_streaming
      ? preprocessQwQResponse(textCompletion, options.model || data.model || "")
      : textCompletion;

    return {
      ...data,
      response: processedTextCompletion,
    };
  }

  const contentBlocks = extractReasoningContentBlocks(message?.content);
  const textContent = contentBlocks.text;
  const thinkingContent =
    contentBlocks.thinking ||
    (typeof message?.reasoning === "string" ? message.reasoning : "") ||
    (typeof message?.reasoning_content === "string" ? message.reasoning_content : "");

  const processedTextContent = !options.is_streaming
    ? preprocessQwQResponse(textContent, options.model || data.model || "")
    : textContent;

  const audioResponse = await formatOpenAIMessageAudio(
    data,
    message,
    processedTextContent,
    options,
  );

  if (audioResponse) {
    return audioResponse;
  }

  return {
    ...data,
    response: processedTextContent,
    ...(thinkingContent ? { thinking: thinkingContent } : {}),
    ...message,
  };
}

function extractOpenAIResponsesText(output: any): string {
  if (!Array.isArray(output)) {
    return "";
  }

  return output
    .flatMap((item: any) => {
      if (typeof item?.text === "string") {
        return [item.text];
      }

      if (Array.isArray(item?.content)) {
        return item.content
          .map((content: any) => content?.text)
          .filter((text: unknown): text is string => typeof text === "string");
      }

      return [];
    })
    .join("");
}

function extractOpenAIResponsesImages(output: any): string[] {
  if (!Array.isArray(output)) {
    return [];
  }

  return output
    .filter(
      (item: any) => item?.type === "image_generation_call" && typeof item.result === "string",
    )
    .map((item: any) => item.result);
}

function sanitiseOpenAIResponsesOutput(output: unknown): unknown {
  if (!Array.isArray(output)) {
    return output;
  }

  return output.map((item) => {
    if (!isRecord(item) || item.type !== "image_generation_call") {
      return item;
    }

    const { result: _base64Image, ...sanitisedItem } = item;

    return sanitisedItem;
  });
}

function extractOpenAIResponsesToolCalls(output: any): any[] {
  if (!Array.isArray(output)) {
    return [];
  }

  return output.flatMap((item: any) => {
    if (item?.type === "function_call" && item.call_id && item.name) {
      return [
        {
          id: item.call_id,
          type: "function",
          function: {
            name: fromPerplexityAgentToolName(item.name),
            arguments: item.arguments || "{}",
          },
          ...(readGoogleThoughtSignature(item)
            ? { thought_signature: readGoogleThoughtSignature(item) }
            : {}),
        },
      ];
    }

    if (
      item?.type === "mcp_approval_request" &&
      typeof item.id === "string" &&
      typeof item.server_label === "string" &&
      typeof item.name === "string"
    ) {
      return [
        {
          id: item.id,
          type: "function",
          function: {
            name: HOSTED_MCP_APPROVAL_TOOL_NAME,
            arguments: JSON.stringify({
              approvalRequestId: item.id,
              serverLabel: item.server_label,
              toolName: item.name,
              arguments: item.arguments,
            }),
          },
        },
      ];
    }

    return [];
  });
}

function extractOpenAIResponsesAnnotations(output: any): any[] {
  if (!Array.isArray(output)) {
    return [];
  }

  return output.flatMap((item: any) => {
    if (!Array.isArray(item?.content)) {
      return [];
    }

    return item.content.flatMap((content: any) =>
      Array.isArray(content?.annotations) ? content.annotations : [],
    );
  });
}

export const openAIAdapter: ChatAdapter = {
  formatContent: (content) =>
    content
      .filter((item) => item.type !== "markdown_document" && item.type !== "thinking")
      .map(formatOpenAIChatContent),
  formatSystemPrompt: (systemPrompt) => ({ role: "developer", content: systemPrompt }),
  formatResponse: formatOpenAIResponse,
};

export const compatibleAdapter: ChatAdapter = {
  formatResponse: formatOpenAIResponse,
};

export const textSystemCompatibleAdapter: ChatAdapter = {
  ...compatibleAdapter,
  formatSystemPrompt: toTextSystemMessage,
};

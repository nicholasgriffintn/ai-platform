import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { hasToolCalls } from "@ngriffin_uk/polychat-utility-server/tool-calls";

import type { ChatAdapter, ResponseFormatOptions } from "../../../formatter/adapter.js";
import {
  formatSelectionText,
  readDataUrlData,
  readDataUrlMimeType,
} from "../../../formatter/content-parts.js";
import { getGeneratedMediaContext, getModalityState } from "../../../formatter/response-media.js";
import { persistInlineGeneratedAsset } from "../../../generated-media.js";
import type { Message, MessageContent } from "../../../types/index.js";
import { readGoogleThoughtSignature } from "../../../utils/googleThoughtSignatures.js";

function formatGoogleAIContent(item: MessageContent): any {
  if (item.type === "text") {
    return { text: item.text };
  }

  if (item.type === "image_url" && item.image_url?.url) {
    return {
      inlineData: {
        mimeType: readDataUrlMimeType(item.image_url.url),
        data: readDataUrlData(item.image_url.url),
      },
    };
  }

  if (item.type === "input_audio" && item.input_audio?.data) {
    return {
      inlineData: {
        mimeType: `audio/${item.input_audio.format || "mp3"}`,
        data: item.input_audio.data,
      },
    };
  }

  if (item.type === "audio_url" && item.audio_url?.url) {
    return {
      inlineData: {
        mimeType: readDataUrlMimeType(item.audio_url.url),
        data: readDataUrlData(item.audio_url.url),
      },
    };
  }

  if (item.type === "markdown_document") {
    return null;
  }

  if (item.type === "selection" && item.selection) {
    return { text: formatSelectionText(item.selection) };
  }

  if (item.type === "thinking") {
    return null;
  }

  return item;
}

function formatGoogleMessage(message: Message, content: any): Message {
  const googleMessage: Message = {
    role: message.role,
    parts: Array.isArray(content) ? content : [{ text: content }],
    content: "",
  };

  if (message.role === "assistant" && hasToolCalls(message.tool_calls)) {
    googleMessage.tool_calls = message.tool_calls;
  }

  return googleMessage;
}

function getGoogleInlineData(
  part: Record<string, any>,
): { data: string; mimeType?: string } | undefined {
  const inlineData = part.inlineData ?? part.inline_data;

  if (!inlineData || typeof inlineData !== "object") {
    return undefined;
  }

  const data = inlineData.data;

  if (typeof data !== "string" || data.length === 0) {
    return undefined;
  }

  const mimeType =
    typeof inlineData.mimeType === "string"
      ? inlineData.mimeType
      : typeof inlineData.mime_type === "string"
        ? inlineData.mime_type
        : undefined;

  return { data, mimeType };
}

function resolveGoogleInlineAssetKind(
  mimeType: string | undefined,
  options: ResponseFormatOptions,
): "image" | "audio" | undefined {
  if (mimeType?.startsWith("image/")) {
    return "image";
  }

  if (mimeType?.startsWith("audio/")) {
    return "audio";
  }

  const modalityState = getModalityState(options.modalities);

  if (modalityState.producesImages) {
    return "image";
  }

  if (modalityState.producesAudio) {
    return "audio";
  }

  return undefined;
}

async function persistGoogleInlineAsset(
  asset: { data: string; mimeType?: string },
  kind: "image" | "audio",
  options: ResponseFormatOptions,
): Promise<{ key?: string; url: string; mimeType: string }> {
  return await persistInlineGeneratedAsset(getGeneratedMediaContext(options), asset, kind);
}

function stripGoogleInlineDataPayload(part: Record<string, any>): Record<string, any> {
  const inlineData = part.inlineData ?? part.inline_data;

  if (!inlineData || typeof inlineData !== "object") {
    return part;
  }

  const { data: _data, ...safeInlineData } = inlineData;

  if (part.inlineData) {
    return { ...part, inlineData: safeInlineData };
  }

  return { ...part, inline_data: safeInlineData };
}

function stripGoogleResponseInlineData(data: any): any {
  if (!Array.isArray(data.candidates)) {
    return data;
  }

  return {
    ...data,
    candidates: data.candidates.map((candidate: any) => ({
      ...candidate,
      content: {
        ...candidate.content,
        parts: Array.isArray(candidate.content?.parts)
          ? candidate.content.parts.map((part: any) => stripGoogleInlineDataPayload(part))
          : candidate.content?.parts,
      },
    })),
  };
}

async function formatGoogleStudioResponse(
  data: any,
  options: ResponseFormatOptions = {},
): Promise<any> {
  if (!data.candidates || !data.candidates[0]?.content?.parts) {
    const blockReason =
      data.promptFeedback?.blockReason ?? data.candidates?.[0]?.finishReason ?? null;

    return {
      ...data,
      response: "",
      tool_calls: [],
      ...(blockReason ? { refusal: `Blocked by the provider (${String(blockReason)})` } : {}),
    };
  }

  const parts = data.candidates[0].content.parts;
  const toolCalls: Record<string, any>[] = [];
  const responseParts: Array<Record<string, any>> = [];
  const assets: Array<{
    key?: string;
    url: string;
    mimeType: string;
    type: "image" | "audio";
  }> = [];

  let textResponse = "";
  let thinkingResponse = "";

  for (const [index, part] of parts.entries()) {
    if (part.text) {
      if (part.thought) {
        thinkingResponse += (thinkingResponse ? "\n" : "") + part.text;
      } else {
        textResponse += (textResponse ? "\n" : "") + part.text;
      }
    } else if (part.functionCall) {
      const fc = part.functionCall;

      toolCalls.push({
        id: typeof fc.id === "string" && fc.id ? fc.id : `call_${generateId()}`,
        type: "function",
        ...(readGoogleThoughtSignature(part)
          ? { thought_signature: readGoogleThoughtSignature(part) }
          : {}),
        function: {
          name: fc.name,
          arguments: JSON.stringify(fc.args ?? {}),
        },
      });
    } else if (part.executableCode) {
      const code = part.executableCode;
      const language = code.language?.toLowerCase() || "code";

      textResponse += `\n\n<artifact identifier="executable-code-${index}" type="application/code" language="${language}" title="Executable ${language} Code">${code.code}</artifact>`;
    } else if (part.codeExecutionResult) {
      const result = part.codeExecutionResult;

      if (result.output) {
        textResponse += `\n\n${result.output}\n\n`;
      }
    } else {
      const inlineAsset = getGoogleInlineData(part);
      const kind = resolveGoogleInlineAssetKind(inlineAsset?.mimeType, options);

      if (inlineAsset && kind) {
        const persisted = await persistGoogleInlineAsset(inlineAsset, kind, options);

        assets.push({ ...persisted, type: kind });
        responseParts.push(
          kind === "image"
            ? {
                type: "image_url",
                image_url: { url: persisted.url },
              }
            : {
                type: "audio_url",
                audio_url: { url: persisted.url },
              },
        );
      }
    }
  }

  let newData = data.data;
  const searchGrounding = data.candidates[0].groundingMetadata;

  if (searchGrounding) {
    if (!newData) {
      newData = {};
    }

    const cleanedSearchGrounding = {
      ...searchGrounding,
      searchEntryPoint: {
        ...searchGrounding.searchEntryPoint,
        renderedContent: undefined,
      },
      groundingSupports: {},
    };

    newData.searchGrounding = cleanedSearchGrounding;
  }

  const urlContextMetadata =
    data.candidates[0].urlContextMetadata ?? data.candidates[0].url_context_metadata;

  if (urlContextMetadata) {
    if (!newData) {
      newData = {};
    }

    newData.urlContext = urlContextMetadata;
  }

  if (assets.length > 0) {
    if (!newData) {
      newData = {};
    }

    newData.assets = assets;
  }

  const response =
    responseParts.length > 0
      ? [...(textResponse ? [{ type: "text", text: textResponse }] : []), ...responseParts]
      : textResponse;
  const safeData = assets.length > 0 ? stripGoogleResponseInlineData(data) : data;

  return {
    ...safeData,
    response,
    thinking: thinkingResponse,
    data: newData,
    tool_calls: toolCalls,
  };
}

export const googleAdapter: ChatAdapter = {
  formatContent: (content) => content.map(formatGoogleAIContent).filter((item) => item !== null),
  formatMessage: formatGoogleMessage,
  formatSystemPrompt: () => null,
  formatResponse: formatGoogleStudioResponse,
};

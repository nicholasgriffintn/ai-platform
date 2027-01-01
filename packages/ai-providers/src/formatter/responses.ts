import { isRecord, readTrimmedString } from "@ngriffin_uk/polychat-utility-core";

import { preprocessQwQResponse } from "../unterminated-thinking.js";
import { readProviderRefusal } from "../utils/generation-signals.js";
import type { ChatAdapterOwner, ResponseFormatOptions } from "./adapter.js";
import { extractReasoningContentBlocks } from "./content-blocks.js";

export async function formatProviderResponse(
  provider: ChatAdapterOwner,
  data: any,
  options: ResponseFormatOptions = {},
): Promise<any> {
  const format = provider.adapter?.formatResponse ?? formatGenericResponse;
  const formatted = await format(data, options);

  if (!isRecord(formatted) || formatted.refusal || readTrimmedString(formatted.response)) {
    return formatted;
  }

  const refusal = readProviderRefusal(data);

  return refusal ? { ...formatted, refusal } : formatted;
}

function formatGenericResponse(data: any, options: ResponseFormatOptions): any {
  if (data.response !== undefined) {
    return data;
  }

  let textContent = "";
  let thinkingContent = "";
  let signatureContent = "";

  if (data.choices?.[0]) {
    if (data.choices[0].message?.content) {
      const message = data.choices[0].message;
      const contentBlocks = extractReasoningContentBlocks(message.content);

      textContent = contentBlocks.text;
      thinkingContent =
        contentBlocks.thinking ||
        (typeof message.reasoning === "string" ? message.reasoning : "") ||
        (typeof message.reasoning_content === "string" ? message.reasoning_content : "");
    } else if (data.choices[0].delta?.content !== undefined) {
      const delta = data.choices[0].delta;
      const contentBlocks = extractReasoningContentBlocks(delta.content);

      textContent = contentBlocks.text;
      thinkingContent =
        contentBlocks.thinking ||
        (typeof delta.reasoning === "string" ? delta.reasoning : "") ||
        (typeof delta.reasoning_content === "string" ? delta.reasoning_content : "");
    } else if (data.choices[0].text) {
      textContent = data.choices[0].text;
    }
  } else if (data.delta?.text) {
    textContent = data.delta.text;
  } else if (data.content && typeof data.content === "string") {
    textContent = data.content;
  } else if (data.content && Array.isArray(data.content)) {
    textContent = data.content
      .filter((item: any) => item.type === "text" && item.text)
      .map((item: any) => item.text)
      .join(" ");

    const thinkingContentItem = data.content.find(
      (item: any) => item.type === "thinking" && item.thinking,
    );

    thinkingContent = thinkingContentItem?.thinking || "";
    signatureContent = thinkingContentItem?.signature || "";
  } else if (data.message?.content) {
    if (typeof data.message.content === "string") {
      textContent = data.message.content;
    } else if (Array.isArray(data.message.content)) {
      textContent = data.message.content
        .filter((item: any) => item.type === "text" && item.text)
        .map((item: any) => item.text)
        .join(" ");

      const thinkingContentItem = data.message.content.find(
        (item: any) => item.type === "thinking" && item.thinking,
      );

      thinkingContent = thinkingContentItem?.thinking || "";
      signatureContent = thinkingContentItem?.signature || "";
    }
  }

  const processedTextContent = !options.is_streaming
    ? preprocessQwQResponse(textContent, options.model || data.model || "")
    : textContent;

  return {
    ...data,
    response: processedTextContent,
    thinking: thinkingContent,
    signature: signatureContent,
  };
}

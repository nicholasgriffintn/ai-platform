import { escapeHtml, isRecord } from "@ngriffin_uk/polychat-utility-core";

import type { Message, MessageContent } from "../types/index.js";

export function formatSelectionText(selection: NonNullable<MessageContent["selection"]>): string {
  if (!selection.source) {
    return selection.selectedText;
  }

  const sourceAttributes =
    selection.source.kind === "message"
      ? `kind="message" message_id="${escapeHtml(selection.source.messageId)}" role="${selection.source.role}"${selection.source.runId ? ` run_id="${escapeHtml(selection.source.runId)}"` : ""}`
      : `kind="artifact" identifier="${escapeHtml(selection.source.identifier)}" type="${escapeHtml(selection.source.type)}"${selection.source.title ? ` title="${escapeHtml(selection.source.title)}"` : ""}`;

  return [
    "<selection>",
    `<source ${sourceAttributes} />`,
    "<selected_text>",
    selection.selectedText,
    "</selected_text>",
    ...(selection.comment ? ["<comment>", selection.comment, "</comment>"] : []),
    "</selection>",
  ].join("\n");
}

export function readDataUrlMimeType(dataUrl: string): string {
  return dataUrl.match(/^data:([^;]+);base64,/)?.[1] ?? "application/octet-stream";
}

export function readDataUrlData(dataUrl: string): string {
  return dataUrl.match(/^data:([^;]+);base64,(.+)$/)?.[2] ?? dataUrl;
}

export function formatStandardContent(content: MessageContent[]): MessageContent[] {
  return content
    .filter(
      (item) =>
        isRecord(item) &&
        "type" in item &&
        item.type !== "markdown_document" &&
        item.type !== "thinking",
    )
    .map(formatSelectionPart);
}

export function formatSelectionPart(item: MessageContent): MessageContent {
  return item.type === "selection" && item.selection
    ? { type: "text", text: formatSelectionText(item.selection) }
    : item;
}

export function toTextSystemMessage(systemPrompt: string): Message {
  return { role: "system", content: systemPrompt };
}

export function toPartsSystemMessage(systemPrompt: string): Message {
  return { role: "system", content: [{ type: "text", text: systemPrompt }] };
}

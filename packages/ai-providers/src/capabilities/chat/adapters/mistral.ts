import type { ChatAdapter } from "../../../formatter/adapter.js";
import { formatSelectionPart } from "../../../formatter/content-parts.js";
import type { MessageContent } from "../../../types/index.js";
import { compatibleAdapter } from "./openai.js";

function formatMistralContent(item: MessageContent) {
  return item.type === "thinking" && item.thinking
    ? { type: "thinking", thinking: [{ type: "text", text: item.thinking }] }
    : formatSelectionPart(item);
}

export const mistralAdapter: ChatAdapter = {
  ...compatibleAdapter,
  formatContent: (content) =>
    content.filter((item) => item.type !== "markdown_document").map(formatMistralContent),
};

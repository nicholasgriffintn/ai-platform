import { extractTextFromMessageContent } from "@ngriffin_uk/polychat-ai-providers";

export interface LatestUserMessage {
  id?: string;
  index: number;
  text: string;
}

export function findLatestUserMessage(
  history: readonly { id?: string; role: string; content?: unknown }[],
): LatestUserMessage | null {
  const index = history.findLastIndex((message) => message.role === "user");
  const message = history[index];

  return message
    ? {
        ...(message.id ? { id: message.id } : {}),
        index,
        text: extractTextFromMessageContent(message.content),
      }
    : null;
}

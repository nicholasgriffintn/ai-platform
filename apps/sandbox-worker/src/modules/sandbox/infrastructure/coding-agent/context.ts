import type { AgentMessage } from "@earendil-works/pi-agent-core";

const CHARACTERS_PER_TOKEN = 4;
const TRIM_ABOVE = 0.75;
const TRIM_TO = 0.5;
const REMOVED_OUTPUT = "[Older output removed to save space. Run the tool again if you need it.]";

function messageSize(message: AgentMessage): number {
  return JSON.stringify(message.content).length;
}

export function createContextTrimmer(contextWindow: number) {
  const limit = contextWindow * CHARACTERS_PER_TOKEN;
  let trimmedBefore = 0;

  const trim = (messages: AgentMessage[]): AgentMessage[] =>
    messages.map((message, index) =>
      index < trimmedBefore && message.role === "toolResult"
        ? { ...message, content: [{ type: "text", text: REMOVED_OUTPUT }] }
        : message,
    );

  return async (messages: AgentMessage[]): Promise<AgentMessage[]> => {
    const current = trim(messages);
    let size = current.reduce((total, message) => total + messageSize(message), 0);

    if (size <= limit * TRIM_ABOVE) {
      return current;
    }

    while (size > limit * TRIM_TO && trimmedBefore < messages.length - 1) {
      const message = current[trimmedBefore];

      if (message?.role === "toolResult") {
        size -= Math.max(0, messageSize(message) - REMOVED_OUTPUT.length);
      }

      trimmedBefore += 1;
    }

    return trim(messages);
  };
}

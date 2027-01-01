import { createParser } from "eventsource-parser";

const encoder = new TextEncoder();

export function encodeServerSentEvent(value: unknown): Uint8Array {
  return encoder.encode(`data: ${JSON.stringify(value)}\n\n`);
}

export function encodeServerSentEventComment(value: string): Uint8Array {
  return encoder.encode(`: ${value}\n\n`);
}

export function encodeServerSentEventDone(): Uint8Array {
  return encoder.encode("data: [DONE]\n\n");
}

export interface ServerSentEventParserOptions<T> {
  onEvent: (event: T) => void;
  onError?: (error: Error) => void;
  maxEventLength?: number;
}

export interface ServerSentEventParser {
  push(chunk: Uint8Array): void;
  finish(): void;
}

export class ServerSentEventTooLargeError extends Error {
  constructor() {
    super("Stream event exceeded the size limit");
    this.name = "ServerSentEventTooLargeError";
  }
}

export function createServerSentEventParser<T = Record<string, unknown>>({
  onEvent,
  onError,
  maxEventLength,
}: ServerSentEventParserOptions<T>): ServerSentEventParser {
  const decoder = new TextDecoder();
  const parser = createParser({
    maxBufferSize: maxEventLength,
    onEvent: ({ data }) => {
      const payload = data.trim();

      if (!payload || payload === "[DONE]") {
        return;
      }

      let event: T;

      try {
        event = JSON.parse(payload);
      } catch (error) {
        onError?.(error instanceof Error ? error : new Error(String(error)));

        return;
      }

      onEvent(event);
    },
    onError: (error) => {
      if (error.type === "max-buffer-size-exceeded") {
        throw new ServerSentEventTooLargeError();
      }
    },
  });

  return {
    push: (chunk) => parser.feed(decoder.decode(chunk, { stream: true })),
    finish: () => parser.feed(`${decoder.decode()}\n\n`),
  };
}

export async function readServerSentEvents<T = Record<string, unknown>>(
  body: ReadableStream<Uint8Array>,
  options: ServerSentEventParserOptions<T>,
): Promise<void> {
  const reader = body.getReader();
  const parser = createServerSentEventParser(options);

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      parser.push(value);
    }

    parser.finish();
  } finally {
    reader.releaseLock();
  }
}

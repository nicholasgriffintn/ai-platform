import type { Response as WorkersResponse } from "@cloudflare/workers-types";
import { base64ToBuffer } from "@ngriffin_uk/polychat-utility-server/base64";

import type { ProviderEnv, ProviderUser } from "../../env.js";
import type { RealtimeTranscriptionDelay } from "./index.js";

export type RealtimeAudioMessage =
  | { type: "input_audio.append"; audio: string }
  | { type: "input_audio.flush" }
  | { type: "input_audio.end" };

export interface RealtimeTranscriptionRequest {
  env: ProviderEnv;
  user: ProviderUser;
  model?: string;
  delay?: RealtimeTranscriptionDelay;
  language?: string;
  speakerLabels?: boolean;
  vocabulary?: readonly string[];
  onQuotaExhausted?: () => void;
}

export interface RealtimeTranscriptionConnection {
  connect(): Promise<Response | WorkersResponse>;
  handshake?: {
    isReady(data: unknown): boolean;
    message: string;
  };
  toUpstreamMessage(message: RealtimeAudioMessage): string | ArrayBuffer | null;
  toClientMessage(data: unknown): string | string[] | undefined;
}

export const TURN_END_TIMEOUT_MS_BY_DELAY: Record<RealtimeTranscriptionDelay, number> = {
  minimal: 640,
  low: 1600,
  medium: 3200,
  high: 5600,
  xhigh: 8000,
};

export type RealtimeTurnEvent = "start" | "update" | "eager_end" | "resume" | "end";

export function buildTurnMessage(event: RealtimeTurnEvent, transcript?: string): string {
  return JSON.stringify({ type: `turn.${event}`, ...(transcript ? { transcript } : {}) });
}

export function buildErrorMessage(message?: string, code?: unknown): string {
  return JSON.stringify({
    type: "error",
    error: { message, ...(code === undefined ? {} : { code }) },
  });
}

export function connectWebSocket(
  url: string,
  params: Record<string, string | undefined>,
  headers: Record<string, string>,
): Promise<Response> {
  const target = new URL(url);

  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined) {
      target.searchParams.set(name, value);
    }
  }

  return fetch(target, { headers: { ...headers, Upgrade: "websocket" } });
}

export function createBinaryAudioMapper(
  closeType: string,
): RealtimeTranscriptionConnection["toUpstreamMessage"] {
  return (message) => {
    switch (message.type) {
      case "input_audio.append":
        return Uint8Array.from(base64ToBuffer(message.audio)).buffer;
      case "input_audio.end":
        return JSON.stringify({ type: closeType });
      case "input_audio.flush":
        return null;
    }
  };
}

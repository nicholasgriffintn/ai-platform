import type { RealtimeLiveProviderDescriptor } from "@ngriffin_uk/polychat-schemas";
import { isRecord, readNonBlankString } from "@ngriffin_uk/polychat-utility-core";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";

import {
  buildErrorMessage,
  connectWebSocket,
  createBinaryAudioMapper,
  TURN_END_TIMEOUT_MS_BY_DELAY,
  type RealtimeTranscriptionConnection,
} from "../transcription.js";
import {
  TranscriptionProxyRealtimeProvider,
  type ResolvedTranscriptionRequest,
} from "./TranscriptionProxyRealtimeProvider.js";

export const CARTESIA_REALTIME_DESCRIPTOR = {
  id: "cartesia",
  order: 4,
  label: "Cartesia Ink 2 Realtime",
  shortLabel: "Cartesia",
  liveMode: "composed",
  transport: "websocket",
  sessionType: "transcription",
  defaultDelay: "low",
  inputModalities: ["audio"],
  outputModalities: ["text"],
  description: "Ink 2 semantic turn detection and streaming speech-to-text",
  defaultModelId: "ink-2",
  composeWith: { reasoning: true, speech: true },
} satisfies RealtimeLiveProviderDescriptor;

const STT_URL = "https://api.cartesia.ai/stt/turns/websocket";
const STT_API_VERSION = "2026-08-14";

function toClientMessage(data: unknown): string | undefined {
  if (typeof data !== "string") {
    return undefined;
  }

  const payload = safeParseJson<unknown>(data);

  if (!isRecord(payload)) {
    return undefined;
  }

  return readNonBlankString(payload.type) === "error"
    ? buildErrorMessage(
        readNonBlankString(payload.message) ?? readNonBlankString(payload.title),
        readNonBlankString(payload.error_code) ?? payload.status_code,
      )
    : data;
}

export class CartesiaRealtimeProvider extends TranscriptionProxyRealtimeProvider {
  name = "cartesia";
  descriptor = CARTESIA_REALTIME_DESCRIPTOR;
  configuration = {
    apiKeyName: "CARTESIA_API_KEY",
  };
  models = [CARTESIA_REALTIME_DESCRIPTOR.defaultModelId];

  protected async createConnection(
    request: ResolvedTranscriptionRequest,
  ): Promise<RealtimeTranscriptionConnection> {
    const apiKey = await this.getApiKey(request);

    return {
      connect: () =>
        connectWebSocket(
          STT_URL,
          {
            model: request.model,
            encoding: "pcm_s16le",
            sample_rate: "16000",
            cartesia_version: STT_API_VERSION,
            turn_end_timeout_ms: request.delay
              ? String(TURN_END_TIMEOUT_MS_BY_DELAY[request.delay])
              : undefined,
          },
          { "X-API-Key": apiKey },
        ),
      toUpstreamMessage: createBinaryAudioMapper("close"),
      toClientMessage,
    };
  }
}

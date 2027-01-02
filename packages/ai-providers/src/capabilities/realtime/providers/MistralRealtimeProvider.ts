import type { RealtimeLiveProviderDescriptor } from "@ngriffin_uk/polychat-schemas";
import { isRecord } from "@ngriffin_uk/polychat-utility-core";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";

import type { RealtimeSessionRequest, RealtimeTranscriptionDelay } from "../index.js";
import { connectWebSocket, type RealtimeTranscriptionConnection } from "../transcription.js";
import {
  TranscriptionProxyRealtimeProvider,
  type ResolvedTranscriptionRequest,
} from "./TranscriptionProxyRealtimeProvider.js";

export const MISTRAL_REALTIME_DESCRIPTOR = {
  id: "mistral",
  order: 2,
  label: "Mistral Realtime",
  shortLabel: "Mistral",
  liveMode: "composed",
  transport: "websocket",
  sessionType: "transcription",
  defaultDelay: "low",
  inputModalities: ["audio"],
  outputModalities: ["text"],
  description: "Streaming speech-to-text",
  defaultModelId: "voxtral-mini-transcribe-realtime",
  composeWith: { reasoning: true, speech: true },
} satisfies RealtimeLiveProviderDescriptor;

const DEFAULT_TRANSCRIPTION_MODEL = MISTRAL_REALTIME_DESCRIPTOR.defaultModelId;
const MISTRAL_REALTIME_MODEL_ID = "voxtral-mini-transcribe-realtime-3-0";
const MISTRAL_TARGET_DELAY_MS_BY_DELAY: Record<RealtimeTranscriptionDelay, number> = {
  minimal: 240,
  low: 480,
  medium: 800,
  high: 1200,
  xhigh: 2400,
};

const TRANSCRIPTION_URL = "https://api.mistral.ai/v1/audio/transcriptions/realtime";
const USER_AGENT = "polychat-mistral-realtime-proxy/1.0";

function isSessionCreated(data: unknown): boolean {
  const payload = typeof data === "string" ? safeParseJson<unknown>(data) : undefined;

  return isRecord(payload) && payload.type === "session.created";
}

export class MistralRealtimeProvider extends TranscriptionProxyRealtimeProvider {
  name = "mistral";
  descriptor = MISTRAL_REALTIME_DESCRIPTOR;
  configuration = {
    apiKeyName: "MISTRAL_API_KEY",
  };
  models = [DEFAULT_TRANSCRIPTION_MODEL];

  protected override toUpstreamModel(): string {
    return MISTRAL_REALTIME_MODEL_ID;
  }

  protected override resolveUpstreamModel(model?: string): string {
    if (model !== MISTRAL_REALTIME_MODEL_ID) {
      super.resolveUpstreamModel(model);
    }

    return MISTRAL_REALTIME_MODEL_ID;
  }

  protected override buildProxyParams(
    request: RealtimeSessionRequest,
  ): Record<string, string | undefined> {
    return { delay: request.delay, speakers: request.speakerLabels ? "true" : undefined };
  }

  protected override buildSessionExtras(request: RealtimeSessionRequest): Record<string, unknown> {
    return {
      audio: {
        input: { turn_detection: request.speakerLabels ? null : { type: "server" } },
      },
      target_streaming_delay_ms:
        MISTRAL_TARGET_DELAY_MS_BY_DELAY[this.getTranscriptionDelay(request)],
    };
  }

  protected async createConnection(
    request: ResolvedTranscriptionRequest,
  ): Promise<RealtimeTranscriptionConnection> {
    const apiKey = await this.getApiKey(request);

    return {
      connect: () =>
        connectWebSocket(
          TRANSCRIPTION_URL,
          { model: request.model },
          { Authorization: `Bearer ${apiKey}`, "user-agent": USER_AGENT },
        ),
      handshake: {
        isReady: isSessionCreated,
        message: JSON.stringify({
          type: "session.update",
          session: {
            audio_format: this.buildAudioFormat(),
            target_streaming_delay_ms:
              MISTRAL_TARGET_DELAY_MS_BY_DELAY[this.getTranscriptionDelay(request)],
            ...(request.vocabulary?.length ? { context_bias: request.vocabulary } : {}),
            ...(request.speakerLabels ? { diarize: true } : { turn_detection: {} }),
          },
        }),
      },
      toUpstreamMessage: (message) => JSON.stringify(message),
      toClientMessage: (data) => (typeof data === "string" ? data : undefined),
    };
  }
}

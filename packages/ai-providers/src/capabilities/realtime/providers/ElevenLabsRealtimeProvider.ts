import type { RealtimeLiveProviderDescriptor } from "@ngriffin_uk/polychat-schemas";
import { generateId, isRecord, readNonBlankString } from "@ngriffin_uk/polychat-utility-core";
import { base64ToBuffer } from "@ngriffin_uk/polychat-utility-server/base64";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";

import type { RealtimeSessionRequest, RealtimeTranscriptionDelay } from "../index.js";
import {
  buildErrorMessage,
  connectWebSocket,
  type RealtimeTranscriptionConnection,
} from "../transcription.js";
import {
  TranscriptionProxyRealtimeProvider,
  type ResolvedTranscriptionRequest,
} from "./TranscriptionProxyRealtimeProvider.js";

export const ELEVENLABS_REALTIME_DESCRIPTOR = {
  id: "elevenlabs",
  order: 3,
  label: "ElevenLabs Scribe Realtime",
  shortLabel: "ElevenLabs",
  liveMode: "composed",
  transport: "websocket",
  sessionType: "transcription",
  defaultDelay: "minimal",
  inputModalities: ["audio"],
  outputModalities: ["text"],
  description: "Scribe realtime speech-to-text",
  defaultModelId: "scribe_v2_realtime",
  composeWith: { reasoning: true, speech: true },
} satisfies RealtimeLiveProviderDescriptor;

const SPEECH_TO_TEXT_URL = "https://api.elevenlabs.io/v1/speech-to-text/realtime";
const SAMPLE_RATE = 16000;
const PCM_S16LE_BYTES_PER_SAMPLE = 2;
const MIN_COMMIT_AUDIO_MS = 300;
const MIN_COMMIT_AUDIO_BYTES =
  (SAMPLE_RATE * PCM_S16LE_BYTES_PER_SAMPLE * MIN_COMMIT_AUDIO_MS) / 1000;

const ERROR_MESSAGE_TYPES = new Set([
  "auth_error",
  "quota_exceeded",
  "transcriber_error",
  "input_error",
  "invalid_request",
  "error",
  "commit_throttled",
  "unaccepted_terms",
  "rate_limited",
  "queue_overflow",
  "resource_exhausted",
  "session_time_limit_exceeded",
  "chunk_size_exceeded",
  "insufficient_audio_activity",
]);

function createInputAudioChunkMessage({
  audio,
  commit,
}: {
  audio?: string;
  commit: boolean;
}): string {
  return JSON.stringify({
    message_type: "input_audio_chunk",
    audio_base_64: audio ?? "",
    commit,
    sample_rate: SAMPLE_RATE,
  });
}

function createUpstreamMapper(): RealtimeTranscriptionConnection["toUpstreamMessage"] {
  let uncommittedAudioBytes = 0;

  return (message) => {
    if (message.type === "input_audio.append") {
      uncommittedAudioBytes += base64ToBuffer(message.audio).byteLength;

      return createInputAudioChunkMessage({ audio: message.audio, commit: false });
    }

    if (uncommittedAudioBytes < MIN_COMMIT_AUDIO_BYTES) {
      return null;
    }

    uncommittedAudioBytes = 0;

    return createInputAudioChunkMessage({ commit: true });
  };
}

function createSegmentId(): string {
  return `elevenlabs-${generateId()}`;
}

function createClientMapper(
  onQuotaExhausted?: () => void,
): RealtimeTranscriptionConnection["toClientMessage"] {
  let currentSegmentId = createSegmentId();
  let committedSegment: { itemId: string; text: string } | undefined;
  let quotaReported = false;

  const getActiveSegmentId = () => {
    if (committedSegment) {
      currentSegmentId = createSegmentId();
      committedSegment = undefined;
    }

    return currentSegmentId;
  };

  const getCommittedSegmentId = (text: string) => {
    if (committedSegment?.text === text) {
      return committedSegment.itemId;
    }

    if (committedSegment) {
      currentSegmentId = createSegmentId();
    }

    committedSegment = { itemId: currentSegmentId, text };

    return currentSegmentId;
  };

  return (data) => {
    if (typeof data !== "string") {
      return undefined;
    }

    const payload = safeParseJson<unknown>(data);

    if (!isRecord(payload)) {
      return undefined;
    }

    const messageType = readNonBlankString(payload.message_type);
    const text = readNonBlankString(payload.text);

    if (messageType === "partial_transcript" && text) {
      return JSON.stringify({
        type: "transcription.text",
        item_id: getActiveSegmentId(),
        text,
      });
    }

    if (
      (messageType === "committed_transcript" ||
        messageType === "committed_transcript_with_timestamps") &&
      text
    ) {
      const itemId = getCommittedSegmentId(text);

      return [
        JSON.stringify({ type: "transcription.segment", item_id: itemId, text }),
        JSON.stringify({ type: "transcription.done", item_id: itemId }),
      ];
    }

    if (messageType === "session_started") {
      return JSON.stringify({ type: "session.created" });
    }

    if (messageType && ERROR_MESSAGE_TYPES.has(messageType)) {
      if (messageType === "quota_exceeded" && !quotaReported) {
        quotaReported = true;
        onQuotaExhausted?.();
      }

      return buildErrorMessage(
        readNonBlankString(payload.error) ?? readNonBlankString(payload.message) ?? messageType,
        messageType,
      );
    }

    return data;
  };
}

export class ElevenLabsRealtimeProvider extends TranscriptionProxyRealtimeProvider {
  name = "elevenlabs";
  descriptor = ELEVENLABS_REALTIME_DESCRIPTOR;
  configuration = {
    apiKeyName: "ELEVENLABS_API_KEY",
  };
  models = [ELEVENLABS_REALTIME_DESCRIPTOR.defaultModelId];

  protected override buildProxyParams(
    request: RealtimeSessionRequest,
    delay: RealtimeTranscriptionDelay,
  ): Record<string, string | undefined> {
    return { delay, language: request.language };
  }

  protected override buildTranscriptionMetadata(
    request: RealtimeSessionRequest,
    model: string,
  ): Record<string, string> {
    return { model, ...(request.language ? { language_code: request.language } : {}) };
  }

  protected async createConnection(
    request: ResolvedTranscriptionRequest,
  ): Promise<RealtimeTranscriptionConnection> {
    const apiKey = await this.getApiKey(request);

    return {
      connect: () =>
        connectWebSocket(
          SPEECH_TO_TEXT_URL,
          { model_id: request.model, commit_strategy: "vad", language_code: request.language },
          { "xi-api-key": apiKey },
        ),
      toUpstreamMessage: createUpstreamMapper(),
      toClientMessage: createClientMapper(request.onQuotaExhausted),
    };
  }
}

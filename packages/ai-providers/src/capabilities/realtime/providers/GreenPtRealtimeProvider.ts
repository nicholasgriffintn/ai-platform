import type { RealtimeLiveProviderDescriptor } from "@ngriffin_uk/polychat-schemas";
import { isRecord, readNonBlankString } from "@ngriffin_uk/polychat-utility-core";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";

import { GREENPT_API_KEY_ENV } from "../../../utils/greenpt.js";
import type { RealtimeSessionRequest, RealtimeTranscriptionDelay } from "../index.js";
import {
  buildErrorMessage,
  connectWebSocket,
  createBinaryAudioMapper,
  type RealtimeTranscriptionConnection,
} from "../transcription.js";
import {
  TranscriptionProxyRealtimeProvider,
  type ResolvedTranscriptionRequest,
} from "./TranscriptionProxyRealtimeProvider.js";

export const GREENPT_REALTIME_DESCRIPTOR = {
  id: "greenpt",
  order: 5,
  label: "GreenPT Realtime",
  shortLabel: "GreenPT",
  liveMode: "composed",
  transport: "websocket",
  sessionType: "transcription",
  defaultDelay: "low",
  inputModalities: ["audio"],
  outputModalities: ["text"],
  description: "Green S streaming speech-to-text",
  defaultModelId: "green-s",
  composeWith: { reasoning: true, speech: true },
} satisfies RealtimeLiveProviderDescriptor;

const LIVE_URL = "https://api.greenpt.ai/v1/listen";
const MULTILINGUAL_MODEL = "green-s-pro";
const IGNORED_MESSAGE_TYPES = new Set(["Metadata", "SpeechStarted", "UtteranceEnd"]);

function toClientMessage(data: unknown): string | undefined {
  if (typeof data !== "string") {
    return undefined;
  }

  const payload = safeParseJson<unknown>(data);

  if (!isRecord(payload)) {
    return undefined;
  }

  const type = readNonBlankString(payload.type);

  if (type === "Results") {
    const channel = isRecord(payload.channel) ? payload.channel : undefined;
    const alternatives = Array.isArray(channel?.alternatives) ? channel.alternatives : [];
    const firstAlternative = isRecord(alternatives[0]) ? alternatives[0] : undefined;
    const text = readNonBlankString(firstAlternative?.transcript);

    return text
      ? JSON.stringify({
          type: payload.is_final === true ? "transcription.segment" : "transcription.text.delta",
          text,
        })
      : undefined;
  }

  if (type === "Error") {
    return buildErrorMessage(
      readNonBlankString(payload.description) ?? readNonBlankString(payload.message),
    );
  }

  return type && IGNORED_MESSAGE_TYPES.has(type) ? undefined : data;
}

export class GreenPtRealtimeProvider extends TranscriptionProxyRealtimeProvider {
  name = "greenpt";
  descriptor = GREENPT_REALTIME_DESCRIPTOR;
  configuration = {
    apiKeyName: GREENPT_API_KEY_ENV,
  };
  models = [GREENPT_REALTIME_DESCRIPTOR.defaultModelId, MULTILINGUAL_MODEL];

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
    return { model, ...(request.language ? { language: request.language } : {}) };
  }

  protected async createConnection(
    request: ResolvedTranscriptionRequest,
  ): Promise<RealtimeTranscriptionConnection> {
    const apiKey = await this.getApiKey(request);

    return {
      connect: () =>
        connectWebSocket(
          LIVE_URL,
          {
            model: request.model,
            encoding: "linear16",
            sample_rate: "16000",
            language: request.language ?? (request.model === MULTILINGUAL_MODEL ? "multi" : "en"),
            punctuate: "true",
            interim_results: request.delay === "xhigh" ? "false" : "true",
          },
          { Authorization: `Token ${apiKey}` },
        ),
      toUpstreamMessage: createBinaryAudioMapper("CloseStream"),
      toClientMessage,
    };
  }
}

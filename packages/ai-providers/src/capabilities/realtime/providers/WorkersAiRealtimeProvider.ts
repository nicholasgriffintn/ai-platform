import type { RealtimeLiveProviderDescriptor } from "@ngriffin_uk/polychat-schemas";
import { isRecord, readNonBlankString } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";

import type { RealtimeProviderConfiguration } from "../index.js";
import {
  buildErrorMessage,
  buildTurnMessage,
  createBinaryAudioMapper,
  TURN_END_TIMEOUT_MS_BY_DELAY,
  type RealtimeTranscriptionConnection,
  type RealtimeTurnEvent,
} from "../transcription.js";
import {
  TranscriptionProxyRealtimeProvider,
  type ResolvedTranscriptionRequest,
} from "./TranscriptionProxyRealtimeProvider.js";

const FLUX_MODEL = "@cf/deepgram/flux";

export const WORKERS_AI_REALTIME_DESCRIPTOR = {
  id: "workers-ai",
  order: 6,
  label: "Workers AI Flux",
  shortLabel: "Workers AI",
  liveMode: "composed",
  transport: "websocket",
  sessionType: "transcription",
  defaultDelay: "low",
  inputModalities: ["audio"],
  outputModalities: ["text"],
  description: "Deepgram Flux turn-aware speech-to-text on Cloudflare",
  defaultModelId: FLUX_MODEL,
  composeWith: { reasoning: true, speech: true },
} satisfies RealtimeLiveProviderDescriptor;

const FLUX_TURN_EVENTS: Record<string, RealtimeTurnEvent> = {
  StartOfTurn: "start",
  Update: "update",
  EagerEndOfTurn: "eager_end",
  TurnResumed: "resume",
  EndOfTurn: "end",
};

function toClientMessage(data: unknown): string | undefined {
  const text = data instanceof ArrayBuffer ? new TextDecoder().decode(data) : data;
  const payload = typeof text === "string" ? safeParseJson<unknown>(text) : undefined;

  if (!isRecord(payload)) {
    return undefined;
  }

  if (readNonBlankString(payload.type)?.toLowerCase() === "error") {
    return buildErrorMessage(
      readNonBlankString(payload.description) ?? readNonBlankString(payload.message),
      readNonBlankString(payload.code),
    );
  }

  const event = readNonBlankString(payload.event);
  const turnEvent = event ? FLUX_TURN_EVENTS[event] : undefined;
  const transcript = readNonBlankString(payload.transcript);

  if (!turnEvent || (turnEvent === "update" && !transcript)) {
    return undefined;
  }

  return buildTurnMessage(turnEvent, transcript);
}

export class WorkersAiRealtimeProvider extends TranscriptionProxyRealtimeProvider {
  name = "workers-ai";
  descriptor = WORKERS_AI_REALTIME_DESCRIPTOR;
  configuration: RealtimeProviderConfiguration = {};
  models = [WORKERS_AI_REALTIME_DESCRIPTOR.defaultModelId];

  protected async createConnection({
    env,
    user,
    delay,
  }: ResolvedTranscriptionRequest): Promise<RealtimeTranscriptionConnection> {
    const inference = this.runtime.providers.resolve("inference", this.name, { env });
    const connect = inference.connect?.bind(inference);

    if (!connect) {
      throw new AssistantError(
        `${this.descriptor.shortLabel} does not accept live connections`,
        ErrorType.CONFIGURATION_ERROR,
      );
    }

    return {
      connect: () =>
        connect({
          env,
          user,
          model: FLUX_MODEL,
          input: {
            encoding: "linear16",
            sample_rate: "16000",
            ...(delay ? { eot_timeout_ms: String(TURN_END_TIMEOUT_MS_BY_DELAY[delay]) } : {}),
          },
        }),
      toUpstreamMessage: createBinaryAudioMapper("CloseStream"),
      toClientMessage,
    };
  }
}

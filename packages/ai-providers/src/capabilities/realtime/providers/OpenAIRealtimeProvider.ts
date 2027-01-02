import type { RealtimeLiveProviderDescriptor } from "@ngriffin_uk/polychat-schemas";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { sha256Hex } from "@ngriffin_uk/polychat-utility-server/crypto";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { fetchProviderJson } from "../../../fetch.js";
import {
  BaseRealtimeProvider,
  resolveSessionModalities,
  resolveSessionTransport,
  type RealtimeSessionSupportByType,
} from "../base.js";
import type {
  RealtimeCallRequest,
  RealtimeSessionType,
  RealtimeSessionRequest,
  RealtimeTranscriptionDelay,
} from "../index.js";
import type { RealtimeModality, RealtimeTransport } from "../modalities.js";
import { buildGrantedRealtimeProxyUrl } from "./proxyUrl.js";

export const OPENAI_REALTIME_DESCRIPTOR = {
  id: "openai",
  order: 0,
  label: "OpenAI Realtime",
  shortLabel: "OpenAI",
  liveMode: "native",
  transport: "webrtc",
  sessionType: "realtime",
  inputModalities: ["audio"],
  outputModalities: ["audio"],
  description: "WebRTC voice agent",
  defaultModelId: "gpt-realtime-2.1",
  supportsTranscriptionSession: true,
} satisfies RealtimeLiveProviderDescriptor;

const DEFAULT_REALTIME_MODEL = OPENAI_REALTIME_DESCRIPTOR.defaultModelId;

export const OPENAI_LIVE_MODEL = "gpt-live-1";
export const OPENAI_LIVE_PROTOCOL = "openai-live";
const OPENAI_LIVE_SESSIONS_URL = "https://api.openai.com/v1/live/sessions";
const OPENAI_LIVE_PROXY_PATH = "/realtime/openai/live/calls";
const DEFAULT_TRANSLATION_MODEL = "gpt-realtime-translate";
const DEFAULT_TRANSCRIPTION_MODEL = "gpt-live-transcribe";
const DEFAULT_REALTIME_INPUT_TRANSCRIPTION_MODEL = "gpt-live-transcribe";
const OPENAI_WEBRTC_CALL_URL = "https://api.openai.com/v1/realtime/calls";
const OPENAI_WEBRTC_TRANSLATION_CALL_URL = "https://api.openai.com/v1/realtime/translations/calls";
const OPENAI_CLIENT_SECRETS_URL = "https://api.openai.com/v1/realtime/client_secrets";
const OPENAI_TRANSLATION_CLIENT_SECRETS_URL =
  "https://api.openai.com/v1/realtime/translations/client_secrets";
const DEFAULT_MODELS_BY_TYPE = {
  realtime: DEFAULT_REALTIME_MODEL,
  translation: DEFAULT_TRANSLATION_MODEL,
  transcription: DEFAULT_TRANSCRIPTION_MODEL,
} satisfies Record<RealtimeSessionRequest["type"], string>;
const LANGUAGE_LIST_TRANSCRIPTION_MODELS = new Set([DEFAULT_TRANSCRIPTION_MODEL]);
const DEFAULT_LANGUAGE = "en";
const DEFAULT_VOICE = "marin";
const DEFAULT_TRANSPORT: RealtimeTransport = "webrtc";
const DEFAULT_TRANSCRIPTION_DELAY: RealtimeTranscriptionDelay = "low";
const TRANSCRIPTION_DELAYS = new Set<RealtimeTranscriptionDelay>([
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
]);

const REALTIME_TURN_DETECTION = {
  type: "semantic_vad",
  eagerness: "auto",
  create_response: true,
  interrupt_response: true,
};

const SESSIONS: RealtimeSessionSupportByType = {
  realtime: {
    models: [DEFAULT_REALTIME_MODEL, "gpt-realtime-2.1-mini", "gpt-realtime-2", OPENAI_LIVE_MODEL],
    input: { supported: ["text", "audio", "image"], default: ["text", "audio"] },
    output: { supported: ["text", "audio"], default: ["audio"] },
  },
  translation: {
    models: [DEFAULT_TRANSLATION_MODEL],
    input: { supported: ["audio"], default: ["audio"] },
    output: { supported: ["text", "audio"], default: ["text", "audio"] },
  },
  transcription: {
    models: [DEFAULT_TRANSCRIPTION_MODEL, "gpt-realtime-whisper"],
    input: { supported: ["audio"], default: ["audio"] },
    output: { supported: ["text"], default: ["text"] },
  },
};

const PASSED_THROUGH_CALL_STATUSES = new Set([400, 401, 403, 429]);

interface OpenAIRealtimeClientSecretResponse {
  value: string;
  expires_at: number;
  session?: Record<string, unknown> & {
    id?: string;
  };
}

export class OpenAIRealtimeProvider extends BaseRealtimeProvider {
  name = "openai";
  descriptor = OPENAI_REALTIME_DESCRIPTOR;
  configuration = { apiKeyName: "OPENAI_API_KEY" };
  models = Object.values(SESSIONS).flatMap(({ models }) => models);

  getDefaultModel(type: RealtimeSessionType): string {
    return DEFAULT_MODELS_BY_TYPE[type];
  }

  private async resolveModel(request: RealtimeSessionRequest): Promise<string> {
    const { matchingModel } = await this.resolveModelConfig(request, SESSIONS[request.type].models);

    return matchingModel;
  }

  private buildTranscriptionLanguage(
    model: string,
    language: string | undefined,
  ): { languages: string[] } | { language: string } {
    const resolvedLanguage = language ?? DEFAULT_LANGUAGE;

    return LANGUAGE_LIST_TRANSCRIPTION_MODELS.has(model)
      ? { languages: [resolvedLanguage] }
      : { language: resolvedLanguage };
  }

  private resolveModalities(request: RealtimeSessionRequest) {
    const modalities = resolveSessionModalities(request, SESSIONS[request.type]);

    if (
      request.type === "realtime" &&
      modalities.outputModalities.includes("audio") &&
      modalities.outputModalities.includes("text")
    ) {
      throw new AssistantError(
        "OpenAI realtime sessions support audio or text output, not both",
        ErrorType.PARAMS_ERROR,
      );
    }

    return modalities;
  }

  buildAudioFormat(): Record<string, unknown> {
    return {
      type: "audio/pcm",
      rate: 24000,
    };
  }

  getTranscriptionDelay(request: RealtimeSessionRequest): RealtimeTranscriptionDelay {
    const delay = request.delay ?? DEFAULT_TRANSCRIPTION_DELAY;

    if (!TRANSCRIPTION_DELAYS.has(delay)) {
      throw new AssistantError("Invalid transcription delay specified", ErrorType.PARAMS_ERROR);
    }

    return delay;
  }

  private async buildTranscriptionSessionBody(
    request: RealtimeSessionRequest,
  ): Promise<Record<string, unknown>> {
    const model = await this.resolveModel(request);

    return {
      session: {
        type: "transcription",
        audio: {
          input: {
            format: this.buildAudioFormat(),
            transcription: {
              model,
              ...this.buildTranscriptionLanguage(model, request.language),
              delay: this.getTranscriptionDelay(request),
            },
            turn_detection: null,
          },
        },
      },
    };
  }

  private async buildRealtimeSessionBody(
    request: RealtimeSessionRequest,
  ): Promise<Record<string, unknown>> {
    const model = await this.resolveModel(request);
    const { outputModalities } = this.resolveModalities(request);
    const audioOutput = outputModalities.includes("audio")
      ? {
          output: {
            format: this.buildAudioFormat(),
            voice: request.voice ?? DEFAULT_VOICE,
          },
        }
      : {};

    return {
      session: {
        type: "realtime",
        model,
        output_modalities: outputModalities,
        ...(request.instructions ? { instructions: request.instructions } : {}),
        audio: {
          input: {
            format: this.buildAudioFormat(),
            transcription: {
              model: DEFAULT_REALTIME_INPUT_TRANSCRIPTION_MODEL,
              ...this.buildTranscriptionLanguage(
                DEFAULT_REALTIME_INPUT_TRANSCRIPTION_MODEL,
                request.language,
              ),
            },
            turn_detection: REALTIME_TURN_DETECTION,
          },
          ...audioOutput,
        },
      },
    };
  }

  private async buildTranslationSessionBody(
    request: RealtimeSessionRequest,
  ): Promise<Record<string, unknown>> {
    const model = await this.resolveModel(request);

    return {
      session: {
        model,
        audio: {
          output: {
            language: request.targetLanguage ?? DEFAULT_LANGUAGE,
          },
        },
      },
    };
  }

  private normalizeClientSecretResponse(
    response: OpenAIRealtimeClientSecretResponse,
    type: RealtimeSessionType,
  ) {
    const session = response.session;

    return {
      ...session,
      provider: this.name,
      transport: DEFAULT_TRANSPORT,
      url: type === "translation" ? OPENAI_WEBRTC_TRANSLATION_CALL_URL : OPENAI_WEBRTC_CALL_URL,
      client_secret: {
        value: response.value,
        expires_at: response.expires_at,
      },
    };
  }

  private async createLiveSession(
    request: RealtimeSessionRequest,
    {
      model,
      transport,
      inputModalities,
      outputModalities,
    }: {
      model: string;
      transport: RealtimeTransport;
      inputModalities: RealtimeModality[];
      outputModalities: RealtimeModality[];
    },
  ): Promise<unknown> {
    const sessionId = generateId();
    const proxy = await buildGrantedRealtimeProxyUrl({
      host: this.runtime.host,
      apiBaseUrl: request.apiBaseUrl ?? request.env.API_BASE_URL,
      byok: request.credentialAuthority === "byok",
      env: request.env,
      model,
      params: {
        instructions: request.instructions,
        voice: request.voice,
      },
      path: OPENAI_LIVE_PROXY_PATH,
      provider: this.name,
      scheme: "https",
      sessionId,
      userId: request.user.id,
    });

    return {
      id: sessionId,
      object: "realtime.session",
      type: "realtime",
      provider: this.name,
      transport,
      protocol: OPENAI_LIVE_PROTOCOL,
      model,
      url: proxy.url,
      proxy_grant_expires_at: proxy.expiresAt,
      client_secret: { value: "", expires_at: proxy.expiresAt },
      input_modalities: inputModalities,
      output_modalities: outputModalities,
      modalities: outputModalities,
      audio: {
        input: { format: this.buildAudioFormat() },
        output: { format: this.buildAudioFormat(), voice: request.voice ?? DEFAULT_VOICE },
      },
    };
  }

  private async post<T>(
    url: string,
    request: Pick<RealtimeSessionRequest, "env" | "user" | "credentialAuthority">,
    body: Record<string, unknown>,
  ): Promise<T> {
    return fetchProviderJson<T>(this.name, url, {
      apiKey: await this.getApiKey(request),
      headers: { "OpenAI-Safety-Identifier": await sha256Hex(`user:${request.user.id}`) },
      body,
    });
  }

  async answerCall(request: RealtimeCallRequest): Promise<string> {
    const { model, instructions, voice, delegationModel, offer } = request;

    if (model !== OPENAI_LIVE_MODEL) {
      throw new AssistantError("Invalid model specified", ErrorType.PARAMS_ERROR);
    }

    const { transport } = await this.post<{ transport?: { sdp?: string } }>(
      OPENAI_LIVE_SESSIONS_URL,
      request,
      {
        session: {
          model,
          ...(instructions ? { instructions } : {}),
          audio: { output: { voice: voice ?? DEFAULT_VOICE } },
          ...(delegationModel
            ? { delegation: { type: "responses", responses: { model: delegationModel } } }
            : {}),
        },
        transport: { type: "webrtc", sdp: offer },
      },
    ).catch((cause: unknown) => {
      const status = cause instanceof AssistantError ? cause.statusCode : 502;

      throw new AssistantError(
        "GPT-Live session failed",
        ErrorType.PROVIDER_ERROR,
        PASSED_THROUGH_CALL_STATUSES.has(status) ? status : 502,
        { cause },
      );
    });

    if (!transport?.sdp?.trim()) {
      throw new AssistantError("GPT-Live session failed", ErrorType.PROVIDER_ERROR, 502);
    }

    return transport.sdp;
  }

  async createSession(request: RealtimeSessionRequest): Promise<unknown> {
    if (
      request.type !== "realtime" &&
      request.type !== "translation" &&
      request.type !== "transcription"
    ) {
      throw new AssistantError("Invalid session type", ErrorType.PARAMS_ERROR);
    }

    const transport = resolveSessionTransport(request, DEFAULT_TRANSPORT);
    const { inputModalities, outputModalities } = this.resolveModalities(request);

    if (request.type === "realtime") {
      const model = await this.resolveModel(request);

      if (model === OPENAI_LIVE_MODEL) {
        return this.createLiveSession(request, {
          model,
          transport,
          inputModalities,
          outputModalities,
        });
      }
    }

    const body =
      request.type === "realtime"
        ? await this.buildRealtimeSessionBody(request)
        : request.type === "translation"
          ? await this.buildTranslationSessionBody(request)
          : await this.buildTranscriptionSessionBody(request);
    const endpoint =
      request.type === "translation"
        ? OPENAI_TRANSLATION_CLIENT_SECRETS_URL
        : OPENAI_CLIENT_SECRETS_URL;

    const clientSecret = await this.post<OpenAIRealtimeClientSecretResponse>(
      endpoint,
      request,
      body,
    );

    return {
      ...(this.normalizeClientSecretResponse(clientSecret, request.type) as Record<
        string,
        unknown
      >),
      transport,
      input_modalities: inputModalities,
      output_modalities: outputModalities,
      modalities: outputModalities,
    };
  }
}

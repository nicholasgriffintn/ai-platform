import type { RealtimeLiveProviderDescriptor } from "@ngriffin_uk/polychat-schemas";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { fetchProviderJson } from "../../../fetch.js";
import { formatGoogleStudioModelResource } from "../../../utils/googleStudio.js";
import {
  BaseRealtimeProvider,
  resolveSessionModalities,
  resolveSessionTransport,
  type RealtimeSessionSupportByType,
} from "../base.js";
import type { RealtimeSessionRequest, RealtimeSessionType } from "../index.js";
import type { RealtimeModality } from "../modalities.js";

export const GOOGLE_REALTIME_DESCRIPTOR = {
  id: "google-ai-studio",
  order: 1,
  label: "Gemini Live",
  shortLabel: "Gemini",
  liveMode: "native",
  transport: "websocket",
  sessionType: "realtime",
  inputModalities: ["audio", "video"],
  outputModalities: ["audio"],
  description: "WebSocket voice and vision",
  defaultModelId: "gemini-3.8-live",
  supportsVideoInput: true,
  supportsTranscriptionSession: true,
} satisfies RealtimeLiveProviderDescriptor;

const DEFAULT_REALTIME_MODEL = GOOGLE_REALTIME_DESCRIPTOR.defaultModelId;
const DEFAULT_TRANSCRIPTION_MODEL = "gemini-3.5-transcribe-live";
const DEFAULT_TRANSLATION_MODEL = "gemini-3.5-live-translate-preview";
const DEFAULT_LANGUAGE = "en";
const DEFAULT_MODELS_BY_TYPE: Record<RealtimeSessionType, string> = {
  realtime: DEFAULT_REALTIME_MODEL,
  translation: DEFAULT_TRANSLATION_MODEL,
  transcription: DEFAULT_TRANSCRIPTION_MODEL,
};
const LIVE_WEBSOCKET_URL =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained";
const AUTH_TOKEN_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/auth_tokens";
const DEFAULT_VOICE = "Kore";
const TOKEN_LIFETIME_MS = 2 * 60 * 60 * 1000;
const NEW_SESSION_LIFETIME_MS = 60 * 1000;

const SESSIONS: RealtimeSessionSupportByType = {
  realtime: {
    models: [DEFAULT_REALTIME_MODEL, "gemini-3.8-live-extended-thinking"],
    input: { supported: ["text", "audio", "image", "video"], default: ["audio"] },
    output: { supported: ["text", "audio"], default: ["audio"] },
  },
  translation: {
    models: [DEFAULT_TRANSLATION_MODEL],
    input: { supported: ["audio"], default: ["audio"] },
    output: { supported: ["audio"], default: ["audio"] },
  },
  transcription: {
    models: [DEFAULT_TRANSCRIPTION_MODEL],
    input: { supported: ["audio"], default: ["audio"] },
    output: { supported: ["text"], default: ["text"] },
  },
};

interface GoogleAuthTokenResponse {
  name: string;
  expireTime?: string;
  newSessionExpireTime?: string;
}

export class GoogleRealtimeProvider extends BaseRealtimeProvider {
  name = "google-ai-studio";
  descriptor = GOOGLE_REALTIME_DESCRIPTOR;
  configuration = { apiKeyName: "GOOGLE_STUDIO_API_KEY" };
  models = [...SESSIONS.realtime.models];

  getDefaultModel(type: RealtimeSessionType): string {
    return DEFAULT_MODELS_BY_TYPE[type];
  }

  buildAudioFormat(): Record<string, unknown> {
    return {
      type: "audio/pcm",
      rate: 24000,
    };
  }

  private buildRealtimeInputConfig(
    inputModalities: RealtimeModality[],
  ): Record<string, unknown> | undefined {
    if (!inputModalities.includes("video")) {
      return undefined;
    }

    return {
      turnCoverage: "TURN_INCLUDES_AUDIO_ACTIVITY_AND_ALL_VIDEO",
    };
  }

  private buildTranscriptionConfig(request: RealtimeSessionRequest): Record<string, unknown> {
    return {
      responseModalities: ["TEXT"],
      inputAudioTranscription: {
        mode: "VERBATIM",
        languageCodes: request.language ? [request.language] : [],
      },
      sessionResumption: {},
    };
  }

  private buildTranslationConfig(request: RealtimeSessionRequest): Record<string, unknown> {
    return {
      responseModalities: ["AUDIO"],
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      translationConfig: {
        targetLanguageCode: request.targetLanguage ?? DEFAULT_LANGUAGE,
        echoTargetLanguage: false,
      },
      sessionResumption: {},
    };
  }

  private buildLiveConfig({
    request,
    inputModalities,
    outputModalities,
  }: {
    request: RealtimeSessionRequest;
    inputModalities: RealtimeModality[];
    outputModalities: RealtimeModality[];
  }): Record<string, unknown> {
    if (request.type === "transcription") {
      return this.buildTranscriptionConfig(request);
    }

    if (request.type === "translation") {
      return this.buildTranslationConfig(request);
    }

    const responseModalities = outputModalities.map((modality) => modality.toUpperCase());
    const realtimeInputConfig = this.buildRealtimeInputConfig(inputModalities);

    return {
      responseModalities,
      ...(outputModalities.includes("audio")
        ? {
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: request.voice ?? DEFAULT_VOICE,
                },
              },
            },
          }
        : {}),
      ...(realtimeInputConfig ? { realtimeInputConfig } : {}),
      ...(request.instructions
        ? {
            systemInstruction: {
              parts: [{ text: request.instructions }],
            },
          }
        : {}),
      sessionResumption: {},
      contextWindowCompression: { slidingWindow: {} },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
    };
  }

  private buildLiveSetup(model: string, config: Record<string, unknown>): Record<string, unknown> {
    const { responseModalities, speechConfig, translationConfig, ...setupConfig } = config;

    return {
      model: formatGoogleStudioModelResource(model),
      generationConfig: {
        responseModalities,
        ...(speechConfig ? { speechConfig } : {}),
        ...(translationConfig ? { translationConfig } : {}),
      },
      ...setupConfig,
    };
  }

  private buildTokenRequestBody(
    request: RealtimeSessionRequest,
    model: string,
    inputModalities: RealtimeModality[],
    outputModalities: RealtimeModality[],
  ): Record<string, unknown> {
    const now = Date.now();
    const config = this.buildLiveConfig({ request, inputModalities, outputModalities });

    return {
      uses: 1,
      expireTime: new Date(now + TOKEN_LIFETIME_MS).toISOString(),
      newSessionExpireTime: new Date(now + NEW_SESSION_LIFETIME_MS).toISOString(),
      liveConnectConstraints: {
        model: formatGoogleStudioModelResource(model),
        config,
      },
    };
  }

  private buildWebSocketUrl(token: string): string {
    const url = new URL(LIVE_WEBSOCKET_URL);

    url.searchParams.set("access_token", token);

    return url.toString();
  }

  async createSession(request: RealtimeSessionRequest): Promise<unknown> {
    const session = SESSIONS[request.type];
    const transport = resolveSessionTransport(request, "websocket");
    const { inputModalities, outputModalities } = resolveSessionModalities(request, session);
    const { matchingModel: model } = await this.resolveModelConfig(request, session.models);
    const apiKey = await this.getApiKey(request);
    const config = this.buildLiveConfig({ request, inputModalities, outputModalities });
    const setup = this.buildLiveSetup(model, config);
    const body = this.buildTokenRequestBody(request, model, inputModalities, outputModalities);

    const token = await fetchProviderJson<GoogleAuthTokenResponse>(this.name, AUTH_TOKEN_ENDPOINT, {
      headers: { "x-goog-api-key": apiKey },
      body,
    });

    if (!token.name) {
      throw new AssistantError("Gemini Live session token missing", ErrorType.PROVIDER_ERROR);
    }

    const audioOutput = outputModalities.includes("audio")
      ? {
          output: {
            format: this.buildAudioFormat(),
            voice: request.voice ?? DEFAULT_VOICE,
          },
        }
      : {};

    return {
      id: token.name,
      object: "realtime.session",
      type: request.type,
      provider: this.name,
      transport,
      protocol: "gemini-live",
      model,
      input_modalities: inputModalities,
      output_modalities: outputModalities,
      modalities: outputModalities,
      audio: {
        input: {
          format: {
            type: "audio/pcm",
            rate: 16000,
          },
        },
        ...audioOutput,
      },
      client_secret: {
        value: token.name,
        expires_at: token.expireTime
          ? Math.floor(new Date(token.expireTime).getTime() / 1000)
          : undefined,
      },
      url: this.buildWebSocketUrl(token.name),
      setup,
    };
  }
}

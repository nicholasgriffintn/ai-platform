import type { ModelConfigItem } from "@ngriffin_uk/polychat-schemas";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { BaseRealtimeProvider } from "../base.js";
import type { RealtimeSessionRequest, RealtimeTranscriptionDelay } from "../index.js";
import type {
  RealtimeTranscriptionConnection,
  RealtimeTranscriptionRequest,
} from "../transcription.js";
import { buildGrantedRealtimeProxyUrl, REALTIME_TRANSCRIPTION_PROXY_PATH } from "./proxyUrl.js";

const DEFAULT_TRANSCRIPTION_DELAY: RealtimeTranscriptionDelay = "low";
const PROXY_AUDIO_FORMAT = { encoding: "pcm_s16le", sample_rate: 16000 } as const;

export type ResolvedTranscriptionRequest = RealtimeTranscriptionRequest & { model: string };

export abstract class TranscriptionProxyRealtimeProvider extends BaseRealtimeProvider {
  protected abstract createConnection(
    request: ResolvedTranscriptionRequest,
  ): Promise<RealtimeTranscriptionConnection>;

  async openTranscription(
    request: RealtimeTranscriptionRequest,
  ): Promise<RealtimeTranscriptionConnection> {
    return this.createConnection({ ...request, model: this.resolveUpstreamModel(request.model) });
  }

  protected resolveUpstreamModel(model = this.descriptor.defaultModelId): string {
    if (!this.models.includes(model)) {
      throw new AssistantError(
        `Invalid ${this.descriptor.shortLabel} realtime model`,
        ErrorType.PARAMS_ERROR,
      );
    }

    return model;
  }

  getDefaultModel(type: RealtimeSessionRequest["type"]): string {
    if (type !== "transcription") {
      throw new AssistantError("Invalid session type", ErrorType.PARAMS_ERROR);
    }

    return this.descriptor.defaultModelId;
  }

  buildAudioFormat(): { encoding: string; sample_rate: number } {
    return { ...PROXY_AUDIO_FORMAT };
  }

  getTranscriptionDelay(
    request: Pick<RealtimeSessionRequest, "delay">,
  ): RealtimeTranscriptionDelay {
    return request.delay ?? this.descriptor.defaultDelay ?? DEFAULT_TRANSCRIPTION_DELAY;
  }

  protected toUpstreamModel(modelConfig: ModelConfigItem): string {
    return modelConfig.matchingModel;
  }

  protected buildProxyParams(
    _request: RealtimeSessionRequest,
    delay: RealtimeTranscriptionDelay,
  ): Record<string, string | undefined> {
    return { delay };
  }

  protected buildTranscriptionMetadata(
    _request: RealtimeSessionRequest,
    model: string,
  ): Record<string, string> {
    return { model };
  }

  protected buildSessionExtras(_request: RealtimeSessionRequest): Record<string, unknown> {
    return {};
  }

  async createSession(request: RealtimeSessionRequest): Promise<unknown> {
    if (request.type !== "transcription") {
      throw new AssistantError("Invalid session type", ErrorType.PARAMS_ERROR);
    }

    const model = this.toUpstreamModel(await this.resolveModelConfig(request, this.models));
    const sessionId = generateId();
    const proxy = await buildGrantedRealtimeProxyUrl({
      host: this.runtime.host,
      apiBaseUrl: request.apiBaseUrl ?? request.env.API_BASE_URL,
      byok: request.credentialAuthority === "byok",
      env: request.env,
      model,
      params: this.buildProxyParams(request, this.getTranscriptionDelay(request)),
      path: REALTIME_TRANSCRIPTION_PROXY_PATH,
      provider: this.name,
      sessionId,
      userId: request.user.id,
    });
    const audioFormat = this.buildAudioFormat();

    return {
      id: sessionId,
      object: "realtime.transcription.session",
      type: "transcription",
      provider: this.name,
      transport: "websocket",
      url: proxy.url,
      proxy_grant_expires_at: proxy.expiresAt,
      audio_format: audioFormat,
      input_audio_format: audioFormat.encoding,
      input_audio_transcription: this.buildTranscriptionMetadata(request, model),
      ...this.buildSessionExtras(request),
    };
  }
}

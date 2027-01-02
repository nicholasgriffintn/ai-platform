import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { bufferToBase64 } from "@ngriffin_uk/polychat-utility-server/base64";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { resolveHostProviderApiKey } from "../../credentials.js";
import { fetchAIResponse } from "../../fetch.js";
import { getAiGatewayCacheHeaders, getAiGatewayMetadataHeaders } from "../../gateway.js";
import { trackProviderMetrics } from "../../metrics.js";
import type { ProviderRuntime } from "../../runtime.js";
import { resolveTransport, type RequestTarget } from "../../transport.js";
import type { AudioProvider, AudioSynthesisRequest, AudioSynthesisResult } from "./index.js";

const DEFAULT_MIME_TYPE = "audio/mpeg";
const DEFAULT_EXTENSION = "mp3";

export interface SynthesisedSpeech {
  audio: ArrayBuffer | Uint8Array;
  model: string;
  mimeType?: string;
  extension?: string;
  metadata?: Record<string, unknown>;
}

export interface SpeechEndpoint {
  baseUrl: string;
  path: string;
  apiKeyName: string;
  authHeaders(apiKey: string): Record<string, string>;
}

export abstract class BaseAudioProvider implements AudioProvider {
  abstract name: string;

  constructor(protected readonly runtime: ProviderRuntime) {}

  protected abstract createSpeech(
    request: AudioSynthesisRequest,
    slug: string,
  ): Promise<SynthesisedSpeech>;

  async synthesize(request: AudioSynthesisRequest): Promise<AudioSynthesisResult> {
    if (request.store && !request.storage) {
      throw new AssistantError(
        `${this.name} audio provider requires a storage service`,
        ErrorType.CONFIGURATION_ERROR,
      );
    }

    const slug = this.resolveSlug(request);
    const {
      audio,
      model,
      mimeType = DEFAULT_MIME_TYPE,
      extension = DEFAULT_EXTENSION,
      ...speech
    } = await trackProviderMetrics(this.runtime.host, {
      provider: this.name,
      model: request.model ?? this.name,
      env: request.env,
      userId: request.user?.id,
      operation: () => this.createSpeech(request, slug),
    });

    if (audio.byteLength === 0) {
      throw new AssistantError(`${this.name} returned no audio`, ErrorType.PROVIDER_ERROR);
    }

    const metadata = { ...request.metadata, engine: this.name, model, ...speech.metadata };

    if (!request.store || !request.storage) {
      const audioBase64 = bufferToBase64(audio);

      return {
        audioBase64,
        audioDataUrl: `data:${mimeType};base64,${audioBase64}`,
        audioMimeType: mimeType,
        metadata,
      };
    }

    const key = `audio/${slug.replace(/^\//, "")}${slug.endsWith(`.${extension}`) ? "" : `.${extension}`}`;

    await request.storage.uploadGeneratedMedia(key, audio, {
      mimeType,
      model,
      provider: this.name,
    });

    return { key, audioMimeType: mimeType, metadata };
  }

  protected async resolveEndpoint(
    { env, user }: Pick<AudioSynthesisRequest, "env" | "user">,
    { baseUrl, path, apiKeyName, authHeaders }: SpeechEndpoint,
  ): Promise<RequestTarget> {
    const apiKey = await resolveHostProviderApiKey(this.runtime.host, {
      env,
      providerName: this.name,
      envKeyName: apiKeyName,
      userId: user?.id,
    });

    return resolveTransport({
      provider: this.name,
      endpoint: path,
      headers: {
        ...authHeaders(apiKey),
        "Content-Type": "application/json",
        "cf-aig-metadata": JSON.stringify(getAiGatewayMetadataHeaders({ user })),
        ...getAiGatewayCacheHeaders(),
      },
      env,
      isOpenAiCompatible: false,
      directBaseUrl: baseUrl,
      userId: user?.id,
      keyStore: this.runtime.host.keyStore(env),
    });
  }

  protected async requestAudio(
    request: AudioSynthesisRequest,
    endpoint: SpeechEndpoint,
    body: Record<string, unknown>,
  ): Promise<ArrayBuffer> {
    const response = await fetchAIResponse<Response>(
      this.name,
      await this.resolveEndpoint(request, endpoint),
      body,
      { responseType: "raw" },
    );

    return response.arrayBuffer();
  }

  private resolveSlug({ slug, user }: AudioSynthesisRequest): string {
    return (
      slug ??
      `tts/${String(user?.email || user?.id || "anonymous").replace(/[^a-zA-Z0-9]/g, "-")}-${generateId()}`
    );
  }
}

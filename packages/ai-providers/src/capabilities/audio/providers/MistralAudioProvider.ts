import { base64ToBuffer, bufferToBase64 } from "@ngriffin_uk/polychat-utility-server/base64";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import z from "zod/v4";

import { fetchAIResponse, fetchProviderJson } from "../../../fetch.js";
import { BaseAudioProvider, type SpeechEndpoint, type SynthesisedSpeech } from "../base.js";
import { getAudioFormatMetadata, resolveAudioResponseFormat } from "../formats.js";
import type {
  AudioSynthesisRequest,
  AudioVoiceCreateRequest,
  AudioVoiceDeleteRequest,
} from "../index.js";

const MISTRAL_API_BASE_URL = "https://api.mistral.ai";
const MISTRAL_TTS_MODEL = "voxtral-mini-tts-3-0";
const DEFAULT_VOICE_ID = "voice_1787";
const MISTRAL_PRESET_VOICE_PATTERN = /^(?:voice_\d+|[a-z]{2}_[a-z]+_[a-z]+)$/;

const mistralVoiceResponseSchema = z.object({ id: z.string().min(1) });

export function isMistralPresetVoiceId(voiceId: string): boolean {
  return MISTRAL_PRESET_VOICE_PATTERN.test(voiceId);
}

type MistralSpeechResponse = {
  audio_data?: unknown;
  eventId?: string;
  log_id?: string;
  cacheStatus?: string;
};

const voicesEndpoint = (path = ""): SpeechEndpoint => ({
  baseUrl: MISTRAL_API_BASE_URL,
  path: `${MISTRAL_API_BASE_URL}/v1/audio/voices${path}`,
  apiKeyName: "MISTRAL_API_KEY",
  authHeaders: (apiKey) => ({ Authorization: `Bearer ${apiKey}` }),
});

const SPEECH_ENDPOINT: SpeechEndpoint = { ...voicesEndpoint(), path: "v1/audio/speech" };

export class MistralAudioProvider extends BaseAudioProvider {
  name = "mistral";

  protected async createSpeech(request: AudioSynthesisRequest): Promise<SynthesisedSpeech> {
    const model = request.model ?? MISTRAL_TTS_MODEL;
    const voice = request.refAudio ? undefined : (request.voice ?? DEFAULT_VOICE_ID);
    const responseFormat = resolveAudioResponseFormat(request.responseFormat);
    const response = await fetchAIResponse<MistralSpeechResponse>(
      this.name,
      await this.resolveEndpoint(request, SPEECH_ENDPOINT),
      {
        model,
        input: request.input,
        response_format: responseFormat,
        expressiveness: request.expressiveness,
        ...(request.refAudio ? { ref_audio: request.refAudio } : { voice_id: voice }),
      },
    );

    if (typeof response.audio_data !== "string") {
      throw new AssistantError("No audio data returned by Mistral", ErrorType.PROVIDER_ERROR);
    }

    return {
      audio: base64ToBuffer(response.audio_data),
      model,
      ...getAudioFormatMetadata(responseFormat),
      metadata: {
        voice,
        responseFormat,
        expressiveness: request.expressiveness,
        eventId: response.eventId,
        logId: response.log_id,
        cacheStatus: response.cacheStatus,
      },
    };
  }

  async createVoice(request: AudioVoiceCreateRequest): Promise<{ id: string }> {
    const target = await this.resolveEndpoint(request, voicesEndpoint());
    const parsed = mistralVoiceResponseSchema.safeParse(
      await fetchProviderJson(this.name, target.url, {
        headers: target.headers,
        body: {
          name: request.name,
          sample_audio: bufferToBase64(new Uint8Array(await request.sample.arrayBuffer())),
          sample_filename: request.sampleFilename,
        },
      }),
    );

    if (!parsed.success) {
      throw new AssistantError("Mistral returned an unexpected voice", ErrorType.PROVIDER_ERROR);
    }

    return { id: parsed.data.id };
  }

  async deleteVoice(request: AudioVoiceDeleteRequest): Promise<void> {
    const target = await this.resolveEndpoint(
      request,
      voicesEndpoint(`/${encodeURIComponent(request.voiceId)}`),
    );

    try {
      await fetchProviderJson(this.name, target.url, {
        method: "DELETE",
        headers: target.headers,
      });
    } catch (error) {
      if (!(error instanceof AssistantError) || error.statusCode !== 404) {
        throw error;
      }
    }
  }
}

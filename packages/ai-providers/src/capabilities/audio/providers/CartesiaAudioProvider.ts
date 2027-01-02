import { SPEECH_PROVIDER_VOICES } from "@ngriffin_uk/polychat-schemas";

import { requireRequestModel } from "../../../utils/required-model.js";
import { BaseAudioProvider, type SpeechEndpoint, type SynthesisedSpeech } from "../base.js";
import type { AudioSynthesisRequest } from "../index.js";

const SPEECH_ENDPOINT: SpeechEndpoint = {
  baseUrl: "https://api.cartesia.ai",
  path: "tts/bytes",
  apiKeyName: "CARTESIA_API_KEY",
  authHeaders: (apiKey) => ({ "X-API-Key": apiKey, "Cartesia-Version": "2026-03-01" }),
};

export class CartesiaAudioProvider extends BaseAudioProvider {
  name = "cartesia";

  protected async createSpeech(request: AudioSynthesisRequest): Promise<SynthesisedSpeech> {
    const model = requireRequestModel(request.model, "speech");
    const voice = request.voice ?? SPEECH_PROVIDER_VOICES.cartesia.roles.narrator;
    const audio = await this.requestAudio(request, SPEECH_ENDPOINT, {
      transcript: request.input,
      model_id: model,
      language: request.locale?.slice(0, 2) || "en",
      voice: { mode: "id", id: voice },
      output_format: { container: "mp3", bit_rate: 128000, sample_rate: 44100 },
    });

    return { audio, model, metadata: { voice } };
  }
}

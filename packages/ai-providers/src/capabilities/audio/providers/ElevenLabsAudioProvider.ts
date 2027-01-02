import { SPEECH_PROVIDER_VOICES } from "@ngriffin_uk/polychat-schemas";

import { requireRequestModel } from "../../../utils/required-model.js";
import { BaseAudioProvider, type SynthesisedSpeech } from "../base.js";
import type { AudioSynthesisRequest } from "../index.js";

export class ElevenLabsAudioProvider extends BaseAudioProvider {
  name = "elevenlabs";

  protected async createSpeech(request: AudioSynthesisRequest): Promise<SynthesisedSpeech> {
    const model = requireRequestModel(request.model, "speech");
    const voice = request.voice ?? SPEECH_PROVIDER_VOICES.elevenlabs.roles.narrator;
    const audio = await this.requestAudio(
      request,
      {
        baseUrl: "https://api.elevenlabs.io",
        path: `v1/text-to-speech/${encodeURIComponent(voice)}`,
        apiKeyName: "ELEVENLABS_API_KEY",
        authHeaders: (apiKey) => ({ "xi-api-key": apiKey }),
      },
      { text: request.input, model_id: model, output_format: "mp3_44100_128" },
    );

    return { audio, model, metadata: { voice } };
  }
}

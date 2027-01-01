import { SPEECH_PROVIDER_VOICES } from "@ngriffin_uk/polychat-schemas";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { PollyProvider } from "../../chat/providers/polly.js";
import { BaseAudioProvider } from "../base.js";
import type { AudioProvider, AudioSynthesisRequest, AudioSynthesisResult } from "../index.js";

const DEFAULT_ENGINE = "generative";

export class PollyAudioProvider extends BaseAudioProvider implements AudioProvider {
  name = "polly";
  private readonly provider = new PollyProvider(this.runtime);

  async synthesize(request: AudioSynthesisRequest): Promise<AudioSynthesisResult> {
    const slugBase = this.resolveSlugBase(request);
    const storage = !request.store ? undefined : this.requireStorage(request);

    const response = await this.provider.getResponse({
      model: request.voice ?? SPEECH_PROVIDER_VOICES.polly.roles.narrator,
      message: request.input,
      env: request.env,
      messages: [],
      context: { env: request.env, user: request.user },
      body: {
        slug: slugBase,
        storageService: storage,
        returnAudio: !request.store,
        engine: request.model ?? DEFAULT_ENGINE,
      },
    });

    if (!request.store && response && typeof response === "object") {
      return {
        audioBase64:
          "audioBase64" in response && typeof response.audioBase64 === "string"
            ? response.audioBase64
            : undefined,
        audioDataUrl:
          "audioDataUrl" in response && typeof response.audioDataUrl === "string"
            ? response.audioDataUrl
            : undefined,
        audioMimeType:
          "audioMimeType" in response && typeof response.audioMimeType === "string"
            ? response.audioMimeType
            : "audio/mpeg",
        metadata: {
          voice: request.voice ?? SPEECH_PROVIDER_VOICES.polly.roles.narrator,
          engine: "amazon-polly",
        },
      };
    }

    if (typeof response !== "string") {
      throw new AssistantError("Polly returned an unexpected payload", ErrorType.PROVIDER_ERROR);
    }

    return {
      key: response,
      metadata: {
        voice: request.voice ?? SPEECH_PROVIDER_VOICES.polly.roles.narrator,
        engine: "amazon-polly",
      },
    };
  }
}

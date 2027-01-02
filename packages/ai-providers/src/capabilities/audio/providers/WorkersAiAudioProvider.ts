import { SPEECH_PROVIDER_VOICES } from "@ngriffin_uk/polychat-schemas";
import { readStreamBytes } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { requireRequestModel } from "../../../utils/required-model.js";
import { BaseAudioProvider, type SynthesisedSpeech } from "../base.js";
import type { AudioSynthesisRequest } from "../index.js";

const SPANISH_MODEL = "@cf/deepgram/aura-2-es";
const SPANISH_VOICE = "aquila";
const ENGLISH_ONLY_MODELS = new Set(["@cf/deepgram/aura-1", "@cf/deepgram/aura-2-en"]);

function resolveSpeechModel(requested: string, locale = "en"): string {
  const language = locale.toLowerCase().slice(0, 2);

  if (language === "en" || !ENGLISH_ONLY_MODELS.has(requested)) {
    return requested;
  }

  if (language === "es") {
    return SPANISH_MODEL;
  }

  throw new AssistantError(
    `Workers AI has no voice for "${locale}". Choose another speech provider.`,
    ErrorType.PARAMS_ERROR,
  );
}

async function readSpeechBytes(result: unknown): Promise<Uint8Array> {
  if (result instanceof ReadableStream) {
    return readStreamBytes(result);
  }

  if (result instanceof ArrayBuffer) {
    return new Uint8Array(result);
  }

  if (result instanceof Uint8Array) {
    return result;
  }

  throw new AssistantError("Workers AI returned no speech", ErrorType.PROVIDER_ERROR);
}

export class WorkersAiAudioProvider extends BaseAudioProvider {
  name = "workers-ai";

  protected async createSpeech(request: AudioSynthesisRequest): Promise<SynthesisedSpeech> {
    const model = resolveSpeechModel(requireRequestModel(request.model, "speech"), request.locale);
    const voice =
      model === SPANISH_MODEL
        ? SPANISH_VOICE
        : (request.voice ?? SPEECH_PROVIDER_VOICES["workers-ai"].roles.narrator);
    const audio = await readSpeechBytes(
      await this.runtime.providers.resolve("inference", this.name, { env: request.env }).run({
        env: request.env,
        user: request.user,
        model,
        input: { text: request.input, speaker: voice, encoding: "mp3" },
        gateway: {
          skipCache: false,
          metadata: request.user?.email ? { email: request.user.email } : {},
        },
      }),
    );

    return { audio, model, metadata: { voice } };
  }
}

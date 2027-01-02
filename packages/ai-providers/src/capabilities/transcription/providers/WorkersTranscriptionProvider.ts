import { bufferToBase64 } from "@ngriffin_uk/polychat-utility-server/base64";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { BaseTranscriptionProvider } from "../base.js";
import type { TranscriptionRequest, TranscriptionResult } from "../index.js";

async function toAudioInput(model: string, file: Blob) {
  if (model === "@cf/deepgram/nova-3") {
    return { body: file.stream(), contentType: file.type || "application/octet-stream" };
  }

  const audioData = await file.arrayBuffer();

  if (model === "@cf/openai/whisper-large-v3-turbo") {
    return bufferToBase64(audioData);
  }

  return [...new Uint8Array(audioData)];
}

export class WorkersTranscriptionProvider extends BaseTranscriptionProvider {
  readonly name = "workers-ai";
  protected readonly label = "Workers AI";

  protected async transcribeAudio(request: TranscriptionRequest): Promise<TranscriptionResult> {
    const { audio, env, user } = request;

    const { model: modelToUse, provider: providerToUse } =
      await this.runtime.host.models.getTranscriptionModel(env, user);

    if (!modelToUse || !providerToUse) {
      throw new AssistantError("Missing model or provider", ErrorType.PARAMS_ERROR);
    }

    if (providerToUse !== "workers-ai") {
      throw new AssistantError("This provider is only for Workers AI", ErrorType.PARAMS_ERROR);
    }

    if (audio.kind !== "file") {
      throw new AssistantError(
        "Workers AI does not accept remote transcription URLs",
        ErrorType.PARAMS_ERROR,
      );
    }

    const MAX_SIZE = 25 * 1024 * 1024;

    if (audio.file.size > MAX_SIZE) {
      throw new AssistantError(
        `File too large for Workers AI (${Math.round(audio.file.size / 1024 / 1024)}MB > 25MB). Use a different transcription provider for larger files.`,
        ErrorType.PARAMS_ERROR,
      );
    }

    const result = await this.runtime.providers.resolve("inference", this.name, { env }).run({
      env,
      user,
      model: modelToUse,
      input: {
        audio: await toAudioInput(modelToUse, audio.file),
      },
    });

    return this.toResult(result);
  }
}

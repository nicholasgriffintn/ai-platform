import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { resolveHostProviderApiKey } from "../../../credentials.js";
import { resolveTransport } from "../../../transport.js";
import { formatProviderError } from "../../../utils/errors.js";
import { BaseTranscriptionProvider } from "../base.js";
import type { TranscriptionRequest, TranscriptionResult } from "../index.js";

const logger = getLogger({ prefix: "lib/transcription/mistral" });

const MISTRAL_MINI_TRANSCRIPTION_MODEL = "voxtral-mini-transcribe-3-0";
const MISTRAL_SMALL_TRANSCRIPTION_MODEL = "voxtral-small-transcribe-3-0";

function resolveMistralTranscriptionModel(model?: string): string {
  return model?.startsWith("voxtral-small")
    ? MISTRAL_SMALL_TRANSCRIPTION_MODEL
    : MISTRAL_MINI_TRANSCRIPTION_MODEL;
}

export class MistralTranscriptionProvider extends BaseTranscriptionProvider {
  readonly name = "mistral";
  protected readonly label = "Mistral";

  protected async transcribeAudio(request: TranscriptionRequest): Promise<TranscriptionResult> {
    const { audio, env, language, model, timestamps = false, user, vocabulary = [] } = request;

    const apiKey = await resolveHostProviderApiKey(this.runtime.host, {
      env,
      providerName: this.name,
      envKeyName: "MISTRAL_API_KEY",
      userId: user?.id,
      logger,
    });
    const formData = new FormData();

    formData.append("file", audio.file, "audio");

    formData.append("model", resolveMistralTranscriptionModel(model));

    if (language) {
      formData.append("language", language);
    }

    if (timestamps) {
      formData.append("timestamp_granularities", "segment");
      formData.append("diarize", "true");
    }

    for (const term of vocabulary) {
      formData.append("context_bias", term);
    }

    const target = await resolveTransport({
      provider: this.name,
      endpoint: "v1/audio/transcriptions",
      headers: { "cf-aig-skip-cache": "true", Authorization: `Bearer ${apiKey}` },
      env,
      isOpenAiCompatible: false,
      directBaseUrl: "https://api.mistral.ai",
      userId: user?.id,
      keyStore: this.runtime.host.keyStore(env),
    });

    const response = await fetch(target.url, {
      method: "POST",
      headers: target.headers,
      body: formData,
    });

    if (!response.ok) {
      throw new AssistantError(
        await formatProviderError(response, "Mistral transcription failed"),
        ErrorType.EXTERNAL_API_ERROR,
        response.status,
      );
    }

    const result: unknown = await response.json();

    return this.toResult(result);
  }
}

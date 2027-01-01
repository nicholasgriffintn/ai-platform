import { bufferToBase64 } from "@ngriffin_uk/polychat-utility-server/base64";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import {
  parseStoredProviderConfiguration,
  requireStoredConfigurationValue,
} from "../../../utils/helpers.js";
import { BaseTranscriptionProvider } from "../base.js";
import type { TranscriptionRequest, TranscriptionResult } from "../index.js";
import { readTranscriptionTimings } from "../timings.js";

const WORKERS_AI_REST_BASE_URL = "https://api.cloudflare.com/client/v4/accounts";

interface WorkersAiRestEnvelope {
  success?: boolean;
  result?: unknown;
  errors?: Array<{ message?: string }>;
}

async function getAudioForBinding(model: string, file: Blob) {
  if (model === "@cf/deepgram/nova-3") {
    return file.stream();
  }

  const audioData = await file.arrayBuffer();

  if (model === "@cf/openai/whisper-large-v3-turbo") {
    return bufferToBase64(audioData);
  }

  return [...new Uint8Array(audioData)];
}

export class WorkersTranscriptionProvider extends BaseTranscriptionProvider {
  name = "workers-ai";

  async transcribe(request: TranscriptionRequest): Promise<TranscriptionResult> {
    this.validateRequest(request);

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

    try {
      const result = await this.runModel(modelToUse, audio.file, { env, user });
      const { text, segments, words } = readTranscriptionTimings(result);

      if (!text) {
        throw new AssistantError("No response from the model");
      }

      return {
        text,
        segments,
        words,
        data: result,
      };
    } catch (error) {
      if (error instanceof AssistantError) {
        throw error;
      }

      throw new AssistantError(
        `Workers AI transcription error: ${error instanceof Error ? error.message : "Unknown error"}`,
        ErrorType.EXTERNAL_API_ERROR,
      );
    }
  }

  private async runModel(
    model: string,
    file: Blob,
    source: Pick<TranscriptionRequest, "env" | "user">,
  ): Promise<unknown> {
    const { env, user } = source;
    const keyStore = this.runtime.host.keyStore(env);
    const rawKey =
      user?.id && keyStore ? await keyStore.getProviderApiKey(user.id, this.name) : undefined;
    const configuration = rawKey ? parseStoredProviderConfiguration(rawKey) : null;

    if (configuration) {
      const accountId = requireStoredConfigurationValue(
        configuration,
        "CLOUDFLARE_ACCOUNT_ID",
        this.name,
      );
      const credential = requireStoredConfigurationValue(
        configuration,
        "CLOUDFLARE_API_KEY",
        this.name,
      );

      return this.runRest(model, file, { accountId, apiKey: credential });
    }

    if (rawKey) {
      throw new AssistantError(
        "Your Workers AI configuration is incomplete. Reconfigure Workers AI in your profile with your account ID and API token.",
        ErrorType.CONFIGURATION_ERROR,
      );
    }

    if (env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_API_KEY) {
      return this.runRest(model, file, {
        accountId: env.CLOUDFLARE_ACCOUNT_ID,
        apiKey: env.CLOUDFLARE_API_KEY,
      });
    }

    if (env.AI) {
      return env.AI.run(model, { audio: await getAudioForBinding(model, file) });
    }

    throw new AssistantError(
      "Workers AI transcription is not configured. Configure Workers AI in your profile, or ask the platform operator to configure the AI binding or platform credentials.",
      ErrorType.CONFIGURATION_ERROR,
    );
  }

  private async runRest(
    model: string,
    file: Blob,
    credentials: { accountId: string; apiKey: string },
  ): Promise<unknown> {
    const response = await fetch(
      `${WORKERS_AI_REST_BASE_URL}/${credentials.accountId}/ai/run/${model}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${credentials.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ audio: bufferToBase64(await file.arrayBuffer()) }),
      },
    );

    const envelope = await response.json<WorkersAiRestEnvelope>();

    if (!response.ok || !envelope.success) {
      const detail = envelope.errors
        ?.map((error) => error.message)
        .filter(Boolean)
        .join("; ");

      throw new AssistantError(
        `Workers AI transcription failed: ${detail || response.statusText}`,
        ErrorType.PROVIDER_ERROR,
        response.status,
      );
    }

    return envelope.result;
  }
}

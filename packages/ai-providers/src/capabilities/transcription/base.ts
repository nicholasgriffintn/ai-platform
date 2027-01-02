import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { ProviderRuntime } from "../../runtime.js";
import { formatProviderError } from "../../utils/errors.js";
import type { TranscriptionProvider, TranscriptionRequest, TranscriptionResult } from "./index.js";
import { readTranscriptionTimings } from "./timings.js";

export abstract class BaseTranscriptionProvider implements TranscriptionProvider {
  abstract readonly name: string;
  protected abstract readonly label: string;

  constructor(protected readonly runtime: ProviderRuntime) {}

  protected abstract transcribeAudio(request: TranscriptionRequest): Promise<TranscriptionResult>;

  async transcribe(request: TranscriptionRequest): Promise<TranscriptionResult> {
    if (!request.audio?.file) {
      throw new AssistantError("Missing audio", ErrorType.PARAMS_ERROR);
    }

    if (!request.user) {
      throw new AssistantError("Missing user", ErrorType.PARAMS_ERROR);
    }

    try {
      return await this.transcribeAudio(request);
    } catch (error) {
      if (error instanceof AssistantError) {
        throw error;
      }

      throw new AssistantError(
        await formatProviderError(error, `${this.label} transcription error`),
        ErrorType.EXTERNAL_API_ERROR,
      );
    }
  }

  protected toResult(data: unknown): TranscriptionResult {
    const { text, segments, words } = readTranscriptionTimings(data);

    if (!text) {
      throw new AssistantError(
        `No transcription text returned from ${this.label}`,
        ErrorType.EXTERNAL_API_ERROR,
      );
    }

    return { text, segments, words, data };
  }
}

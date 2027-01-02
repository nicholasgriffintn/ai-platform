import { BaseTranscriptionProvider } from "../base.js";
import type { TranscriptionRequest, TranscriptionResult } from "../index.js";

const REPLICATE_TRANSCRIBE_VERSION =
  "cbd15da9f839c5f932742f86ce7def3a03c22e2b4171d42823e83e314547003f";

export class ReplicateTranscriptionProvider extends BaseTranscriptionProvider {
  readonly name = "replicate";
  protected readonly label = "Replicate";

  protected async transcribeAudio(request: TranscriptionRequest): Promise<TranscriptionResult> {
    const { audio, env, user } = request;

    const modelConfig = await this.runtime.host.models.getModelConfigByMatchingModel(
      REPLICATE_TRANSCRIBE_VERSION,
    );
    const provider = this.runtime.providers.resolve("chat", modelConfig?.provider || "replicate", {
      env,
      user,
    });
    const context = { env, user };

    const transcriptionData = await provider.getResponse({
      model: REPLICATE_TRANSCRIBE_VERSION,
      messages: [
        {
          role: "user",
          content: {
            file: audio.file,
            language: "en",
            transcript_output_format: "segments_only",
            group_segments: true,
            translate: false,
            offset_seconds: 0,
          },
        },
      ],
      env,
      context,
    });

    return this.toResult(transcriptionData);
  }
}

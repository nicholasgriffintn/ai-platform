import { ModelMediaProvider } from "../../media/model-media.js";
import type { MusicGenerationRequest } from "../index.js";

export class ModelMusicProvider extends ModelMediaProvider<MusicGenerationRequest> {
  protected readonly medium = "music";

  protected buildInput(request: MusicGenerationRequest): Record<string, unknown> {
    return { duration: request.duration, input_audio: request.inputAudio };
  }
}

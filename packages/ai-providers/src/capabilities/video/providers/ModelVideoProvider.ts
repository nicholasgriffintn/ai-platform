import { ModelMediaProvider } from "../../media/model-media.js";
import type { VideoGenerationRequest } from "../index.js";

export class ModelVideoProvider extends ModelMediaProvider<VideoGenerationRequest> {
  protected readonly medium = "video";

  protected buildInput(request: VideoGenerationRequest): Record<string, unknown> {
    return {
      negative_prompt: request.negativePrompt,
      aspect_ratio: request.aspectRatio,
      duration: request.duration ?? request.videoLength,
      width: request.width,
      height: request.height,
      guidance_scale: request.guidanceScale,
    };
  }
}

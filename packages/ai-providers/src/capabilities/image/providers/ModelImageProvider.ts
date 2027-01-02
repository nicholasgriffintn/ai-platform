import { getTextToImageSystemPrompt, isImagePromptStyle } from "@ngriffin_uk/polychat-ai-prompts";

import { ModelMediaProvider } from "../../media/model-media.js";
import type { ImageGenerationRequest, ImageProvider } from "../index.js";

export class ModelImageProvider
  extends ModelMediaProvider<ImageGenerationRequest>
  implements ImageProvider
{
  protected readonly medium = "image";

  protected buildPrompt({ prompt, style }: ImageGenerationRequest): string {
    const stylePrompt = getTextToImageSystemPrompt(
      style && isImagePromptStyle(style) ? style : "default",
    );

    return stylePrompt ? `${stylePrompt}\n\n${prompt}` : prompt;
  }

  protected buildInput(request: ImageGenerationRequest): Record<string, unknown> {
    return {
      aspect_ratio: request.aspectRatio,
      width: request.width,
      height: request.height,
      steps: request.steps,
      num_steps: request.steps,
      seed: request.seed,
    };
  }
}

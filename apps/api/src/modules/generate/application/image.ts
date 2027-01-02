import { randomUint32 } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { ai } from "~/infrastructure/ai";

import { generateMedia, type MediaArgs, type MediaInput, type MediaResponse } from "./media";

const DEFAULT_DIFFUSION_STEPS = 4;
const MAX_DIFFUSION_STEPS = 8;

export interface ImageGenerationParams extends MediaArgs {
  image_style?: string;
  steps?: number;
  aspect_ratio?: string;
  width?: number;
  height?: number;
  seed?: number;
}

export async function generateImage(
  input: MediaInput<ImageGenerationParams>,
): Promise<MediaResponse> {
  const { args } = input;
  const steps = args.steps || DEFAULT_DIFFUSION_STEPS;
  const seed =
    args.seed !== undefined && Number.isInteger(args.seed) && args.seed >= 0
      ? args.seed
      : randomUint32();
  const response = await generateMedia("image", input, (request, routing) => {
    if (steps < 1 || steps > MAX_DIFFUSION_STEPS) {
      throw new AssistantError("Invalid number of diffusion steps", ErrorType.PARAMS_ERROR);
    }

    return ai.image(
      {
        ...request,
        style: args.image_style,
        aspectRatio: args.aspect_ratio,
        width: args.width,
        height: args.height,
        steps,
        seed,
        metadata: { steps },
      },
      routing,
    );
  });

  return response.status === "success"
    ? {
        ...response,
        content: `${response.content} with seed ${seed}. Pass the same seed with an edited prompt to keep the composition.`,
        data: { ...response.data, seed },
      }
    : response;
}

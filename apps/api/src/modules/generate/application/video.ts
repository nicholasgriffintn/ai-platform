import { ai } from "~/infrastructure/ai";

import { generateMedia, type MediaArgs, type MediaInput, type MediaResponse } from "./media";

export interface VideoGenerationParams extends MediaArgs {
  negative_prompt?: string;
  guidance_scale?: number;
  video_length?: number;
  duration?: number;
  height?: number;
  width?: number;
  aspect_ratio?: string;
}

export function generateVideo(input: MediaInput<VideoGenerationParams>): Promise<MediaResponse> {
  const { args } = input;

  return generateMedia("video", input, (request, routing) =>
    ai.video(
      {
        ...request,
        negativePrompt: args.negative_prompt,
        guidanceScale: args.guidance_scale,
        videoLength: args.video_length,
        duration: args.duration,
        height: args.height,
        width: args.width,
        aspectRatio: args.aspect_ratio,
      },
      routing,
    ),
  );
}

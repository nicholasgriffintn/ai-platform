import { ai } from "~/infrastructure/ai";

import { generateMedia, type MediaArgs, type MediaInput, type MediaResponse } from "./media";

export interface MusicGenerationParams extends MediaArgs {
  input_audio?: string;
  duration?: number;
}

export function generateMusic(input: MediaInput<MusicGenerationParams>): Promise<MediaResponse> {
  const { input_audio: inputAudio, duration } = input.args;

  return generateMedia("music", input, (request, routing) =>
    ai.music({ ...request, inputAudio, duration }, routing),
  );
}

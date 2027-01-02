import type {
  MediaGenerationRequest,
  MediaGenerationResult,
  MediaProvider,
} from "../media/index.js";

export interface MusicGenerationRequest extends MediaGenerationRequest {
  inputAudio?: string;
  duration?: number;
}

export type MusicGenerationResult = MediaGenerationResult;
export type MusicProvider = MediaProvider<MusicGenerationRequest>;

import type {
  MediaGenerationRequest,
  MediaGenerationResult,
  MediaProvider,
} from "../media/index.js";

export interface VideoGenerationRequest extends MediaGenerationRequest {
  negativePrompt?: string;
  aspectRatio?: string;
  width?: number;
  height?: number;
  duration?: number;
  videoLength?: number;
  guidanceScale?: number;
}

export type VideoGenerationResult = MediaGenerationResult;
export type VideoProvider = MediaProvider<VideoGenerationRequest>;

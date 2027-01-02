import type { ProviderEnv, ProviderUser } from "../../env.js";
import type {
  MediaGenerationRequest,
  MediaGenerationResult,
  MediaProvider,
} from "../media/index.js";

export interface ImageGenerationRequest extends MediaGenerationRequest {
  style?: string;
  aspectRatio?: string;
  width?: number;
  height?: number;
  steps?: number;
  seed?: number;
}

export type ImageGenerationResult = MediaGenerationResult;

export interface ImageEditRequest {
  env: ProviderEnv;
  user?: ProviderUser;
  model: string;
  prompt: string;
  image: Blob;
}

export interface ImageProvider extends MediaProvider<ImageGenerationRequest> {
  edit?(request: ImageEditRequest): Promise<Uint8Array>;
}

import type { ModelConfigItem } from "@ngriffin_uk/polychat-schemas";
import type { CanvasGenerateRequest } from "@ngriffin_uk/polychat-schemas/experiences";

export type CanvasMode = "image" | "video";

export interface CanvasGenerationInput {
  mode: CanvasMode;
  prompt: string;
  negativePrompt?: string;
  referenceImages?: string[];
  aspectRatio?: string;
  resolution?: string;
  width?: number;
  height?: number;
  durationSeconds?: number;
  generateAudio?: boolean;
  modelOptions?: Record<string, string | number | boolean | string[]>;
}

export type CanvasGenerateParams = CanvasGenerateRequest;

export interface CanvasModelListItem {
  id: string;
  name: string;
  description?: string;
  provider: string;
  costPerRun?: number;
  modalities: ModelConfigItem["modalities"];
  strengths?: string[];
  isFeatured?: boolean;
  requiresReferenceImage?: boolean;
  inputSchema?: ModelConfigItem["inputSchema"];
}

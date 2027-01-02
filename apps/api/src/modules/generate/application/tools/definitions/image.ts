import { imagePromptStyles } from "@ngriffin_uk/polychat-ai-prompts";
import { jsonSchemaToZod } from "@ngriffin_uk/polychat-library-tools";

import type { FunctionToolDescriptor } from "~/types/functions";

import { mediaModelProperties } from "./media-model";

let cachedInputSchema: ReturnType<typeof jsonSchemaToZod> | undefined;

export const create_image: FunctionToolDescriptor = {
  name: "create_image",
  description:
    "Generates visual imagery based on detailed text descriptions. Use when users request illustrations, artwork, diagrams, or visual representations.",
  get inputSchema() {
    cachedInputSchema ??= jsonSchemaToZod({
      type: "object",
      properties: {
        prompt: {
          type: "string",
          description: "the exact prompt passed in",
        },
        image_style: {
          type: "string",
          description: "The style of the image to generate",
          enum: [...imagePromptStyles],
        },
        steps: {
          type: "integer",
          description: "The number of diffusion steps to use",
          minimum: 1,
          maximum: 8,
        },
        ...mediaModelProperties("Image", "image"),
        aspect_ratio: {
          type: "string",
          description: "Aspect ratio for the generated image",
        },
        width: {
          type: "integer",
          description: "Width of the generated image in pixels",
        },
        height: {
          type: "integer",
          description: "Height of the generated image in pixels",
        },
        seed: {
          type: "integer",
          description:
            "Reuse the seed from an earlier image in this conversation when the person asks to tweak it, so the composition stays the same. Omit it for a fresh image.",
          minimum: 0,
          maximum: 4294967295,
        },
      },
      required: ["prompt"],
    });

    return cachedInputSchema;
  },
  type: "byok",
  permissions: ["network"],
  effects: { effectClass: "draft" },
};

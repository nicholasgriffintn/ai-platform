import { jsonSchemaToZod } from "@ngriffin_uk/polychat-library-tools";

import { MUSIC_DEFAULT_DURATION } from "~/config/limits";
import type { FunctionToolDescriptor } from "~/types/functions";

import { mediaModelProperties } from "./media-model";

let cachedInputSchema: ReturnType<typeof jsonSchemaToZod> | undefined;

export const create_music: FunctionToolDescriptor = {
  name: "create_music",
  description:
    "Composes musical pieces based on stylistic and emotional prompts. Use when users request songs, melodies, or audio compositions.",
  get inputSchema() {
    cachedInputSchema ??= jsonSchemaToZod({
      type: "object",
      properties: {
        prompt: {
          type: "string",
          description:
            "Description of the desired music including style, mood, tempo, and instruments",
        },
        input_audio: {
          type: "string",
          description: "An audio file that will influence the generated music.",
        },
        duration: {
          type: "number",
          description: `The duration of the generated music in seconds. Defaults to ${MUSIC_DEFAULT_DURATION} seconds.`,
          default: MUSIC_DEFAULT_DURATION,
        },
        ...mediaModelProperties("Music", "audio"),
      },
      required: ["prompt"],
    });

    return cachedInputSchema;
  },
  type: "byok",
  permissions: ["network"],
  effects: { effectClass: "draft" },
};

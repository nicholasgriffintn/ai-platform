import { readCodeCompletion } from "~/modules/code/application/completion-text";
import { handleCreateNextEditCompletions } from "~/modules/code/application/createNextEditCompletions";
import type { ApiToolDefinition } from "~/types/functions";

import { next_edit_completion as next_edit_completionDescriptor } from "./definitions/next_edit";

export const next_edit_completion: ApiToolDefinition = {
  ...next_edit_completionDescriptor,
  execute: async (args, context) => {
    const req = context.request;

    if (!args.prompt || typeof args.prompt !== "string") {
      return {
        status: "error",
        name: "next_edit_completion",
        content: "A prompt string is required to generate the next edit.",
        role: "tool",
      };
    }

    const response = await handleCreateNextEditCompletions({
      env: req.env,
      user: req.user,
      model: typeof args.model === "string" ? args.model : undefined,
      messages: [
        {
          role: "user",
          content: args.prompt,
        },
      ],
    });

    const completion = readCodeCompletion(response);

    if (!completion.text) {
      return {
        status: "error",
        name: "next_edit_completion",
        content: "The edit model did not return a suggestion.",
        data: response,
        role: "tool",
      };
    }

    return {
      status: "success",
      name: "next_edit_completion",
      content: completion.text,
      data: {
        model: completion.model ?? args.model,
        raw: response,
      },
      role: "tool",
    };
  },
};

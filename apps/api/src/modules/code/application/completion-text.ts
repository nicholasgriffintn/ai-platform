import {
  isProviderPayload,
  readProviderText,
  type ProviderResponse,
} from "@ngriffin_uk/polychat-ai-providers";
import { z } from "zod/v4";

const completionChoicesSchema = z.object({
  choices: z.tuple(
    [
      z.object({
        message: z.object({ content: z.string().nullish() }).nullish(),
        text: z.string().nullish(),
      }),
    ],
    z.unknown(),
  ),
});

export interface CodeCompletion {
  text: string;
  model?: string;
}

export function readCodeCompletion(response: ProviderResponse): CodeCompletion {
  if (typeof response === "string") {
    return { text: response };
  }

  if (!isProviderPayload(response)) {
    return { text: "" };
  }

  const choice = completionChoicesSchema.safeParse(response).data?.choices[0];

  return {
    text: readProviderText(response) || choice?.message?.content || choice?.text || "",
    model: typeof response.model === "string" ? response.model : undefined,
  };
}

import type {
  MediaGenerationRequest,
  MediaGenerationResult,
} from "@ngriffin_uk/polychat-ai-providers";
import { hasProEntitlement } from "@ngriffin_uk/polychat-library-policy";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { sanitiseInput } from "@ngriffin_uk/polychat-utility-server/sanitise";

import { ai } from "~/infrastructure/ai";
import {
  resolveServiceContext,
  type ServiceContext,
} from "~/infrastructure/context/serviceContext";
import { hasUserProviderApiKey } from "~/infrastructure/providers/credentials";
import { requireSystemModel } from "~/modules/models/application/resolve";
import type { IEnv, IUser } from "~/types";

export type MediaKind = "image" | "music" | "video";

export interface MediaArgs {
  prompt: string;
  provider?: string;
  model?: string;
}

export interface MediaInput<TArgs extends MediaArgs> {
  completion_id: string;
  app_url: string | undefined;
  env?: IEnv;
  context?: ServiceContext;
  args: TArgs;
  user?: IUser;
}

export interface MediaResponse {
  status: "success" | "error";
  name: string;
  content: string;
  data: MediaGenerationResult & { seed?: number };
  next?: string;
}

const MEDIA_LABELS: Record<MediaKind, string> = {
  image: "Image",
  music: "Music",
  video: "Video",
};

export async function generateMedia(
  kind: MediaKind,
  { args, app_url, completion_id, context, env, user: requestUser }: MediaInput<MediaArgs>,
  generate: (
    request: MediaGenerationRequest,
    routing: { provider: string },
  ) => Promise<MediaGenerationResult>,
): Promise<MediaResponse> {
  const label = MEDIA_LABELS[kind];
  const name = `create_${kind}`;

  try {
    const prompt = args.prompt ? sanitiseInput(args.prompt).trim() : "";

    if (!prompt) {
      throw new AssistantError("Missing prompt", ErrorType.PARAMS_ERROR);
    }

    const serviceContext = resolveServiceContext({ context, env, user: requestUser });
    const runtimeEnv = serviceContext.env;
    const user = serviceContext.user ?? requestUser;
    const selected = args.model
      ? { id: args.model, provider: args.provider }
      : await requireSystemModel(runtimeEnv, user, kind);
    const { providerName } = await ai.resolveMediaProvider(
      { env: runtimeEnv, model: selected.id },
      { provider: selected.provider },
    );

    if (
      !hasProEntitlement(user) &&
      !(await hasUserProviderApiKey({ env: runtimeEnv, user, providerName }))
    ) {
      throw new AssistantError(
        `${label} generation requires a configured ${providerName} provider key`,
        ErrorType.AUTHORISATION_ERROR,
        403,
      );
    }

    const data = await generate(
      { prompt, env: runtimeEnv, user, completion_id, app_url, model: selected.id },
      { provider: providerName },
    );

    return data.status === "in_progress"
      ? {
          status: "success",
          name,
          content: `${label} generation in progress`,
          next: `The ${kind} finishes in the background and appears here; tell the user it is on its way and do not call ${name} again.`,
          data,
        }
      : { status: "success", name, content: `${label} generated successfully`, data };
  } catch (error) {
    return {
      status: "error",
      name,
      content: error instanceof Error ? error.message : `Failed to generate ${kind}`,
      data: {},
    };
  }
}

import type { ExecutionContext } from "@cloudflare/workers-types";
import { teammateRunConfigurationSchema } from "@ngriffin_uk/polychat-schemas";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import { ConversationRunRepository } from "~/modules/conversations/infrastructure/ConversationRunRepository";
import { readToolInteractionId } from "~/modules/responses/application/runs/interactions";
import type { ResponseCommand } from "~/modules/responses/domain/command";
import type { AnonymousUser, IEnv, IUser } from "~/types";

import { resumeTeammateRun } from "./run-admission";

export async function resumeStoredTeammateInteraction(params: {
  env: IEnv;
  context: ServiceContext;
  body: ResponseCommand;
  user: IUser | undefined;
  anonymousUser: AnonymousUser | undefined;
  executionCtx?: ExecutionContext;
  signal?: AbortSignal;
}) {
  const interactionId = readToolInteractionId(params.body.settings?.options);

  if (!interactionId || !params.body.conversationId) {
    return null;
  }

  params.context.ensureDatabase();
  const run = await params.context.repositories
    .get(ConversationRunRepository)
    .getForInteraction(params.body.conversationId, interactionId);
  const configuration = teammateRunConfigurationSchema.safeParse(run?.resolvedConfiguration);

  if (!configuration.success) {
    return null;
  }

  return resumeTeammateRun({
    ...params,
    teammateId: configuration.data.teammateId,
  });
}

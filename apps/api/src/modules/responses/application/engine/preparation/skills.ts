import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";

import type { Repositories } from "~/infrastructure/database/repositories";
import { CapabilityConfigurationRepository } from "~/modules/capabilities/infrastructure/CapabilityConfigurationRepository";
import {
  createProjectSkillScope,
  resolvePersonalSkillScope,
  resolveSkillCatalog,
  type RequestSkillScope,
} from "~/modules/skills/application";
import { seedRequestSkillRuntime } from "~/modules/skills/application/runtime-state";
import type { ProjectChatContext } from "~/modules/workspaces/application/chatContext";
import type { CoreChatOptions } from "~/types";

const logger = getLogger({ prefix: "services/chat/preparation/skills" });

export async function resolveSkillScope(
  projectContext: ProjectChatContext | null,
  repositories: Repositories | null,
  userId?: number,
): Promise<RequestSkillScope> {
  if (projectContext) {
    return createProjectSkillScope(projectContext.enabledSkillIds);
  }

  if (!repositories || !userId) {
    return { scope: "personal" };
  }

  try {
    return await resolvePersonalSkillScope(
      repositories.get(CapabilityConfigurationRepository),
      userId,
    );
  } catch (error) {
    logger.warn("Failed to load personal skill configuration", { error, userId });

    return { scope: "personal" };
  }
}

export async function resolveScopedSkillCatalog(
  options: CoreChatOptions,
  projectContext: ProjectChatContext | null,
) {
  const userId = options.context?.user?.id;
  const scope = projectContext
    ? { type: "project" as const, id: projectContext.projectId }
    : userId
      ? { type: "personal" as const, id: userId }
      : null;

  if (!options.context || !scope) {
    return null;
  }

  try {
    const catalog = await resolveSkillCatalog(
      options.context,
      scope,
      projectContext ? new Set(projectContext.enabledSkillIds) : undefined,
    );

    seedRequestSkillRuntime(options.context.requestCache, catalog);

    return catalog;
  } catch (error) {
    logger.warn("Failed to load authored skills", {
      error,
      projectId: projectContext?.projectId,
      userId,
    });

    return null;
  }
}

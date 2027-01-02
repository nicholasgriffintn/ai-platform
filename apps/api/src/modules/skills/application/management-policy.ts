import {
  parseUserSkillDocument,
  SkillDocumentError,
} from "@ngriffin_uk/polychat-library-skills-catalogue";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import type { AuthoredSkillScope } from "~/modules/skills/infrastructure/AuthoredSkillRepository";
import { WorkspaceRepository } from "~/modules/workspaces/infrastructure/WorkspaceRepository";

import { resolveProjectSkillGrants } from "./scope";

export const personalSkillScope = (userId: number): AuthoredSkillScope => ({
  type: "personal",
  id: userId,
});

export const projectSkillScope = (projectId: string): AuthoredSkillScope => ({
  type: "project",
  id: projectId,
});

export function parseAuthoredSkillDocument(content: string) {
  try {
    return parseUserSkillDocument(content);
  } catch (error) {
    if (error instanceof SkillDocumentError) {
      throw new AssistantError(error.message, ErrorType.PARAMS_ERROR, 400);
    }

    throw error;
  }
}

export async function listPublishedSkillNames(
  context: ServiceContext,
  projectId: string,
): Promise<Set<string>> {
  const capabilities = await context.repositories
    .get(WorkspaceRepository)
    .listProjectCapabilities(projectId);

  return new Set(resolveProjectSkillGrants(capabilities));
}

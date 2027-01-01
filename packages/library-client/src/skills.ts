import {
  authoredSkillVersionedDocumentSchema,
  type AuthoredSkillDocument,
  type AuthoredSkillDraftInput,
  type AuthoredSkillHistoryResponse,
  type AuthoredSkillImportInput,
  type AuthoredSkillPromotionInput,
  type AuthoredSkillRollbackInput,
  type AuthoredSkillVersionedDocument,
  type SkillAvailability,
  type SkillAvailabilityResponse,
  type SkillGuide,
  type TeachingSkillDraftInput,
} from "@ngriffin_uk/polychat-schemas";

import { listApiItems, requestApi } from "./openapi-client.js";

export function getSkill(skillId: string, projectId?: string): Promise<AuthoredSkillDocument> {
  return requestApi("get", "/skills/documents/{document_id}", {
    path: { document_id: skillId },
    query: { project_id: projectId },
  });
}

export async function getSkillHistory(
  skillId: string,
  projectId?: string,
): Promise<AuthoredSkillHistoryResponse> {
  const history = await requestApi("get", "/skills/documents/{document_id}/revisions", {
    path: { document_id: skillId },
    query: { project_id: projectId },
  });

  return { skill: history.skill, state: history.state, revisions: history.data };
}

export function saveSkillDraft(
  skillId: string,
  input: AuthoredSkillDraftInput,
  projectId?: string,
): Promise<AuthoredSkillVersionedDocument> {
  return requestApi("patch", "/skills/documents/{document_id}/draft", {
    path: { document_id: skillId },
    query: { project_id: projectId },
    body: input,
  });
}

export function promoteSkillDraft(
  skillId: string,
  input: AuthoredSkillPromotionInput,
  projectId?: string,
): Promise<AuthoredSkillVersionedDocument> {
  return requestApi("post", "/skills/documents/{document_id}/promote", {
    path: { document_id: skillId },
    query: { project_id: projectId },
    body: input,
  });
}

export function rollbackSkill(
  skillId: string,
  input: AuthoredSkillRollbackInput,
  projectId?: string,
): Promise<AuthoredSkillVersionedDocument> {
  return requestApi("post", "/skills/documents/{document_id}/rollback", {
    path: { document_id: skillId },
    query: { project_id: projectId },
    body: input,
  });
}

export async function importSkill(
  input: AuthoredSkillImportInput,
  projectId?: string,
): Promise<AuthoredSkillVersionedDocument> {
  return authoredSkillVersionedDocumentSchema.parse(
    await requestApi("post", "/skills/documents", {
      query: { project_id: projectId },
      body: input,
    }),
  );
}

export async function fetchPersonalSkills(): Promise<SkillAvailabilityResponse> {
  return { skills: await listApiItems("/skills") };
}

export function setPersonalSkillEnabled(
  skillId: string,
  enabled: boolean,
): Promise<SkillAvailability> {
  return requestApi("patch", "/skills/{skill_id}", {
    path: { skill_id: skillId },
    body: {
      enabled,
    },
  });
}

export function createSkill(content: string, projectId?: string): Promise<AuthoredSkillDocument> {
  return requestApi("post", "/skills/documents", {
    query: { project_id: projectId },
    body: { content },
  });
}

export async function createTeachingSkillDraft(
  input: TeachingSkillDraftInput,
): Promise<AuthoredSkillVersionedDocument> {
  return authoredSkillVersionedDocumentSchema.parse(
    await requestApi("post", "/skills/documents", { body: input }),
  );
}

export async function deleteSkill(skillId: string, projectId?: string): Promise<void> {
  await requestApi("delete", "/skills/documents/{document_id}", {
    path: { document_id: skillId },
    query: { project_id: projectId },
  });
}

export async function listSkillGuides(): Promise<SkillGuide[]> {
  const page = await requestApi("get", "/skills/guides");

  return page.data;
}

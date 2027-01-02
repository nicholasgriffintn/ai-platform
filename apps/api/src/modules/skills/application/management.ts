import type {
  AuthoredSkill,
  AuthoredSkillDocument,
  AuthoredSkillDraftInput,
  AuthoredSkillHistoryResponse,
  AuthoredSkillImportInput,
  AuthoredSkillInput,
  AuthoredSkillPromotionInput,
  AuthoredSkillRollbackInput,
  AuthoredSkillState,
  AuthoredSkillVersionedDocument,
} from "@ngriffin_uk/polychat-schemas";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import type { CreateWorkspaceAuditRecordInput } from "~/modules/audit/infrastructure/AuditRepository";
import type { AuthoredSkillScope } from "~/modules/skills/infrastructure/AuthoredSkillRepository";
import { requireProjectAccess } from "~/modules/workspaces/application/access";
import { recordProjectAudit } from "~/modules/workspaces/application/audit";

import { getSkillDefinition } from "./catalog";
import {
  listPublishedSkillNames,
  parseAuthoredSkillDocument,
  personalSkillScope,
  projectSkillScope,
} from "./management-policy";
import {
  archiveStoredSkill,
  createStoredSkill,
  getStoredSkill,
  getStoredSkillHistory,
  getStoredSkillState,
  getStoredSkillVersion,
  importStoredSkillRevision,
  listStoredSkills,
  promoteStoredSkillDraft,
  rollbackStoredSkill,
  saveStoredSkillDraft,
} from "./persistence";
import { assertSkillPassesScan } from "./scan-gate";

export interface SkillScope {
  context: ServiceContext;
  userId: number;
  projectId?: string;
}

type SkillAuditBuilder = (
  action: string,
  skillId: string,
  metadata?: Record<string, unknown>,
) => CreateWorkspaceAuditRecordInput;

interface ManagedSkillScope {
  stored: AuthoredSkillScope;
  projectId?: string;
  audit?: SkillAuditBuilder;
}

function found<T>(value: T | null | undefined, subject = "Skill"): T {
  if (!value) {
    throw new AssistantError(`${subject} not found`, ErrorType.NOT_FOUND, 404);
  }

  return value;
}

async function requirePublished(
  context: ServiceContext,
  projectId: string,
  skillId: string,
): Promise<void> {
  const published = await listPublishedSkillNames(context, projectId);

  found(published.has(skillId));
}

async function manageSkills(
  { context, userId, projectId }: SkillScope,
  skillId?: string,
): Promise<ManagedSkillScope> {
  if (!projectId) {
    return { stored: personalSkillScope(userId) };
  }

  const { project } = await requireProjectAccess(context, projectId, ["owner", "admin"]);

  if (skillId) {
    await requirePublished(context, projectId, skillId);
  }

  return {
    stored: projectSkillScope(projectId),
    projectId,
    audit: (action, targetId, metadata = {}) => ({
      workspaceId: project.workspace_id,
      actorUserId: userId,
      action,
      targetType: "skill",
      targetId,
      metadata: { name: targetId, ...metadata },
    }),
  };
}

function publication(
  { projectId, audit }: ManagedSkillScope,
  ...event: Parameters<SkillAuditBuilder>
) {
  return projectId && audit ? { projectPublication: { projectId, audit: audit(...event) } } : {};
}

function parseRevision(skillId: string, input: AuthoredSkillInput) {
  const { frontmatter } = parseAuthoredSkillDocument(input.content);

  if (frontmatter.name !== skillId) {
    throw new AssistantError(
      "A skill name cannot be changed after it is created",
      ErrorType.PARAMS_ERROR,
      400,
    );
  }

  return {
    description: frontmatter.description,
    content: input.content,
    resources: input.resources,
  };
}

export async function listAuthoredSkills(scope: SkillScope): Promise<AuthoredSkill[]> {
  const { context, projectId, userId } = scope;

  if (!projectId) {
    return listStoredSkills(context, personalSkillScope(userId));
  }

  await requireProjectAccess(context, projectId);
  const [stored, published] = await Promise.all([
    listStoredSkills(context, projectSkillScope(projectId), "stable"),
    listPublishedSkillNames(context, projectId),
  ]);

  return stored.filter((skill) => published.has(skill.name));
}

export async function getAuthoredSkill(
  { context, projectId, userId }: SkillScope,
  skillId: string,
): Promise<AuthoredSkillDocument> {
  if (!projectId) {
    return found(await getStoredSkill(context, personalSkillScope(userId), skillId));
  }

  await requireProjectAccess(context, projectId);
  await requirePublished(context, projectId, skillId);

  return found(await getStoredSkill(context, projectSkillScope(projectId), skillId, "stable"));
}

export async function createAuthoredSkill(
  scope: SkillScope,
  input: AuthoredSkillInput,
): Promise<AuthoredSkillDocument> {
  const managed = await manageSkills(scope);
  const { frontmatter } = parseAuthoredSkillDocument(input.content);

  if (await getSkillDefinition(frontmatter.name)) {
    throw new AssistantError(
      `The name ${frontmatter.name} is reserved by a built-in skill`,
      ErrorType.CONFLICT_ERROR,
      409,
    );
  }

  const created = await createStoredSkill(
    scope.context,
    managed.stored,
    frontmatter.name,
    {
      description: frontmatter.description,
      content: input.content,
      resources: input.resources,
      createdByUserId: scope.userId,
    },
    publication(managed, "skill.published", frontmatter.name),
  );

  return created.document;
}

export async function updateAuthoredSkill(
  scope: SkillScope,
  skillId: string,
  input: AuthoredSkillInput,
): Promise<AuthoredSkillDocument> {
  const { stored, audit } = await manageSkills(scope, skillId);

  return found(
    await saveStoredSkillDraft(
      scope.context,
      stored,
      skillId,
      { ...parseRevision(skillId, input), createdByUserId: scope.userId },
      { activate: true, audit: audit?.("skill.updated", skillId) },
    ),
  );
}

export async function deleteAuthoredSkill(
  scope: SkillScope,
  skillId: string,
): Promise<{ deleted: true }> {
  const { stored, projectId } = await manageSkills(scope, skillId);

  found(await archiveStoredSkill(scope.context, stored, skillId));

  if (projectId) {
    await recordProjectAudit(scope.context, projectId, {
      actorUserId: scope.userId,
      action: "skill.unpublished",
      targetType: "skill",
      targetId: skillId,
      metadata: { name: skillId },
    });
  }

  return { deleted: true };
}

export async function getAuthoredSkillState(
  scope: SkillScope,
  skillId: string,
): Promise<AuthoredSkillState> {
  const { stored } = await manageSkills(scope, skillId);

  return found(await getStoredSkillState(scope.context, stored, skillId));
}

export async function getAuthoredSkillHistory(
  scope: SkillScope,
  skillId: string,
): Promise<AuthoredSkillHistoryResponse> {
  const { stored } = await manageSkills(scope, skillId);

  return found(await getStoredSkillHistory(scope.context, stored, skillId));
}

export async function getAuthoredSkillRevision(
  scope: SkillScope,
  skillId: string,
  revisionId: string,
): Promise<AuthoredSkillVersionedDocument> {
  const { stored } = await manageSkills(scope, skillId);

  return found(
    await getStoredSkillVersion(scope.context, stored, skillId, revisionId),
    "Skill revision",
  );
}

export async function saveAuthoredSkillDraft(
  scope: SkillScope,
  skillId: string,
  input: AuthoredSkillDraftInput,
): Promise<AuthoredSkillVersionedDocument> {
  const { stored, audit } = await manageSkills(scope, skillId);

  return found(
    await saveStoredSkillDraft(
      scope.context,
      stored,
      skillId,
      {
        ...parseRevision(skillId, input),
        createdByUserId: scope.userId,
        changeNote: input.changeNote,
      },
      {
        expectedStateVersion: input.expectedStateVersion,
        audit: audit?.("skill.draft_saved", skillId),
      },
    ),
  );
}

export async function promoteAuthoredSkillDraft(
  scope: SkillScope,
  skillId: string,
  input: AuthoredSkillPromotionInput,
): Promise<AuthoredSkillVersionedDocument> {
  const { stored, audit } = await manageSkills(scope, skillId);
  const draft = found(
    await getStoredSkillVersion(scope.context, stored, skillId, input.revisionId),
    "Skill revision",
  );

  assertSkillPassesScan(draft, "promote");

  return found(
    await promoteStoredSkillDraft(
      scope.context,
      stored,
      skillId,
      input.revisionId,
      input.expectedStateVersion,
      { audit: audit?.("skill.promoted", skillId) },
    ),
  );
}

export async function rollbackAuthoredSkill(
  scope: SkillScope,
  skillId: string,
  input: AuthoredSkillRollbackInput,
): Promise<AuthoredSkillVersionedDocument> {
  const { stored, audit } = await manageSkills(scope, skillId);

  return found(
    await rollbackStoredSkill(
      scope.context,
      stored,
      skillId,
      input.revisionId,
      input.expectedStateVersion,
      scope.userId,
      input.changeNote,
      {
        audit: audit?.("skill.rolled_back", skillId, { sourceRevisionId: input.revisionId }),
      },
    ),
    "Skill revision",
  );
}

export async function importAuthoredSkill(
  scope: SkillScope,
  { source }: AuthoredSkillImportInput,
): Promise<AuthoredSkillVersionedDocument> {
  const { context, userId } = scope;
  const target = await manageSkills(scope);
  const { stored: sourceScope } = await manageSkills(
    {
      context,
      userId,
      projectId: source.scope.type === "project" ? source.scope.projectId : undefined,
    },
    source.skillId,
  );
  const revision = found(
    await getStoredSkillVersion(context, sourceScope, source.skillId, source.revisionId),
    "Source skill revision",
  );

  assertSkillPassesScan(revision, "import");

  const created = found(
    await importStoredSkillRevision(
      context,
      sourceScope,
      source.skillId,
      source.revisionId,
      target.stored,
      userId,
      publication(target, "skill.imported", source.skillId, {
        sourceRevisionId: source.revisionId,
      }),
    ),
    "Source skill revision",
  );

  return getAuthoredSkillRevision(scope, created.document.name, created.draftRevisionId);
}

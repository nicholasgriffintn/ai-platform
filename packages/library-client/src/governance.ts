import type {
  CreateTemplateInput,
  ProjectDetail,
  ProjectStarterSummary,
  Template,
  WorkspaceAuditRecord,
  WorkspaceDetail,
  WorkspaceRole,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi, listApiItems } from "./openapi-client.js";

export function listWorkspaceAudit(workspaceId: string): Promise<WorkspaceAuditRecord[]> {
  return listApiItems("/workspaces/{workspace_id}/audit", { path: { workspace_id: workspaceId } });
}

export async function listWorkspaceTemplates(workspaceId: string): Promise<Template[]> {
  return (await requestApi("get", "/templates", { query: { workspace_id: workspaceId } })).data;
}

export async function listTeamTemplates(): Promise<Template[]> {
  return (await requestApi("get", "/templates", { query: { kind: "team" } })).data;
}

export async function createTemplate(input: CreateTemplateInput): Promise<Template> {
  return requestApi("post", "/templates", { body: input });
}

export async function deleteTemplate(templateId: string): Promise<void> {
  await requestApi("delete", "/templates/{template_id}", { path: { template_id: templateId } });
}

export async function instantiateTemplate(
  templateId: string,
  workspaceId: string,
): Promise<ProjectDetail> {
  return requestApi("post", "/projects", {
    body: { workspace_id: workspaceId, template_id: templateId },
  });
}

export async function listProjectStarters(): Promise<ProjectStarterSummary[]> {
  return (await requestApi("get", "/templates/starters")).data;
}

export async function instantiateProjectStarter(
  starterSlug: string,
  workspaceId: string,
): Promise<ProjectDetail> {
  return requestApi("post", "/projects", {
    body: { workspace_id: workspaceId, starter_id: starterSlug },
  });
}

export async function updateWorkspaceMember(
  workspaceId: string,
  userId: number,
  role: Exclude<WorkspaceRole, "owner">,
): Promise<WorkspaceDetail> {
  return requestApi("patch", "/workspaces/{workspace_id}/members/{member_id}", {
    path: { workspace_id: workspaceId, member_id: userId },
    body: { role },
  });
}

export async function removeWorkspaceMember(
  workspaceId: string,
  userId: number,
): Promise<WorkspaceDetail> {
  return requestApi("delete", "/workspaces/{workspace_id}/members/{member_id}", {
    path: { workspace_id: workspaceId, member_id: userId },
  });
}

export async function leaveWorkspace(workspaceId: string): Promise<void> {
  await requestApi("post", "/workspaces/{workspace_id}/leave", {
    path: { workspace_id: workspaceId },
  });
}

export async function transferWorkspaceOwnership(
  workspaceId: string,
  newOwnerUserId: number,
): Promise<WorkspaceDetail> {
  return requestApi("post", "/workspaces/{workspace_id}/transfer_ownership", {
    path: { workspace_id: workspaceId },
    body: { newOwnerUserId },
  });
}

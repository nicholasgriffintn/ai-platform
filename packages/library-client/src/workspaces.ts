import type {
  AddProjectCapabilityInput,
  CreateProjectInput,
  CreateWorkspaceInput,
  CreateWorkspaceInvitationInput,
  ProjectDetail,
  SandboxEnvironmentCacheAction,
  SandboxEnvironmentCacheActionResponse,
  UpdateProjectInput,
  UpdateWorkspaceInput,
  WorkspaceDetail,
  WorkspaceInvitationDelivery,
  WorkspaceSummary,
} from "@ngriffin_uk/polychat-schemas";

import { listApiItems, requestApi } from "./openapi-client.js";

export function listWorkspaces(): Promise<WorkspaceSummary[]> {
  return listApiItems("/workspaces");
}

export function getWorkspace(workspaceId: string): Promise<WorkspaceDetail> {
  return requestApi("get", "/workspaces/{workspace_id}", { path: { workspace_id: workspaceId } });
}

export function createWorkspace(input: CreateWorkspaceInput): Promise<WorkspaceDetail> {
  return requestApi("post", "/workspaces", { body: input });
}

export function updateWorkspace(
  workspaceId: string,
  input: UpdateWorkspaceInput,
): Promise<WorkspaceDetail> {
  return requestApi("patch", "/workspaces/{workspace_id}", {
    path: { workspace_id: workspaceId },
    body: input,
  });
}

export function deleteWorkspace(workspaceId: string): Promise<void> {
  return requestApi("delete", "/workspaces/{workspace_id}", {
    path: { workspace_id: workspaceId },
  }).then(() => undefined);
}

export function createProject(
  workspaceId: string,
  input: CreateProjectInput,
): Promise<ProjectDetail> {
  return requestApi("post", "/projects", { body: { ...input, workspace_id: workspaceId } });
}

export function getProject(projectId: string): Promise<ProjectDetail> {
  return requestApi("get", "/projects/{project_id}", { path: { project_id: projectId } });
}

export function updateProject(
  projectId: string,
  input: UpdateProjectInput,
): Promise<ProjectDetail> {
  return requestApi("patch", "/projects/{project_id}", {
    path: { project_id: projectId },
    body: input,
  });
}

export function archiveProject(projectId: string): Promise<void> {
  return requestApi("delete", "/projects/{project_id}", { path: { project_id: projectId } }).then(
    () => undefined,
  );
}

export function updateProjectEnvironmentCache(
  projectId: string,
  input: SandboxEnvironmentCacheAction,
): Promise<SandboxEnvironmentCacheActionResponse> {
  return requestApi(
    input.action === "rebuild" ? "post" : "delete",
    "/projects/{project_id}/environment_cache",
    { path: { project_id: projectId } },
  );
}

export function inviteWorkspaceMember(
  workspaceId: string,
  input: CreateWorkspaceInvitationInput,
): Promise<WorkspaceInvitationDelivery> {
  return requestApi("post", "/workspaces/{workspace_id}/invitations", {
    path: { workspace_id: workspaceId },
    body: input,
  });
}

export function revokeWorkspaceInvitation(
  workspaceId: string,
  invitationId: string,
): Promise<void> {
  return requestApi("delete", "/workspaces/{workspace_id}/invitations/{invitation_id}", {
    path: { workspace_id: workspaceId, invitation_id: invitationId },
  }).then(() => undefined);
}

export function acceptWorkspaceInvitation(token: string): Promise<WorkspaceDetail> {
  return requestApi("post", "/workspaces/invitations/accept", { body: { token } });
}

export function addProjectCapability(
  projectId: string,
  input: AddProjectCapabilityInput,
): Promise<ProjectDetail> {
  return requestApi("post", "/projects/{project_id}/capabilities", {
    path: { project_id: projectId },
    body: input,
  });
}

export function removeProjectCapability(
  projectId: string,
  capabilityId: string,
): Promise<ProjectDetail> {
  return requestApi("delete", "/projects/{project_id}/capabilities/{capability_id}", {
    path: { project_id: projectId, capability_id: capabilityId },
  });
}

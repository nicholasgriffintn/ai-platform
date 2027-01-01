import type {
  AnswerStandupInput,
  CreateInitiativeInput,
  Initiative,
  InitiativeListResponse,
  OnboardingState,
  ProjectTask,
  ProjectTaskLink,
  ProjectTaskLinkKind,
  ProjectTaskThreadPost,
  ProjectTaskThreadResponse,
  ProposeHireInput,
  RaiseCaseInput,
  SetupPlan,
  SetupPlanState,
  StandupSettings,
  SaveTeamTemplateInput,
  StartOnboardingInput,
  Template,
  UpdateInitiativeInput,
  UpdateWorkspaceTeammateInput,
  WorkActor,
  WorkCostsResponse,
  WorkInboxResponse,
  WorkRailsResponse,
  WorkspaceTeamDirectoryResponse,
  WorkspaceTeammate,
  WorkspaceTeamResponse,
  WorkTaskListResponse,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "./openapi-client.js";

type TaskResult = Promise<{ task: ProjectTask }>;

export function commentOnTask(
  projectId: string,
  taskId: string,
  body: string,
): Promise<{ post: ProjectTaskThreadPost }> {
  return requestApi("post", "/projects/{project_id}/tasks/{task_id}/comment", {
    path: { project_id: projectId, task_id: taskId },
    body: { body },
  });
}

export function assignTask(projectId: string, taskId: string, owner: WorkActor): TaskResult {
  return requestApi("post", "/projects/{project_id}/tasks/{task_id}/assign", {
    path: { project_id: projectId, task_id: taskId },
    body: { owner },
  });
}

export function requestTaskReview(
  projectId: string,
  taskId: string,
  reviewer: WorkActor,
  note: string | null,
): TaskResult {
  return requestApi("post", "/projects/{project_id}/tasks/{task_id}/request_review", {
    path: { project_id: projectId, task_id: taskId },
    body: { reviewer, note },
  });
}

export function reviewTask(
  projectId: string,
  taskId: string,
  decision: "accept" | "changes",
  note: string,
): TaskResult {
  return requestApi("post", "/projects/{project_id}/tasks/{task_id}/review", {
    path: { project_id: projectId, task_id: taskId },
    body: { decision, note },
  });
}

export function blockTask(
  projectId: string,
  taskId: string,
  reason: string,
  unblocker: WorkActor,
): TaskResult {
  return requestApi("post", "/projects/{project_id}/tasks/{task_id}/block", {
    path: { project_id: projectId, task_id: taskId },
    body: { reason, unblocker },
  });
}

export function escalateTask(projectId: string, taskId: string, reason: string): TaskResult {
  return requestApi("post", "/projects/{project_id}/tasks/{task_id}/escalate", {
    path: { project_id: projectId, task_id: taskId },
    body: { reason },
  });
}

export function acceptTaskBreakdown(
  projectId: string,
  taskId: string,
  revision: number,
): TaskResult {
  return requestApi("post", "/projects/{project_id}/tasks/{task_id}/accept_breakdown", {
    path: { project_id: projectId, task_id: taskId },
    body: { revision },
  });
}

export function sendTaskAgain(projectId: string, taskId: string): TaskResult {
  return requestApi("post", "/projects/{project_id}/tasks/{task_id}/send_again", {
    path: { project_id: projectId, task_id: taskId },
  });
}

export function clearTaskEscalation(projectId: string, taskId: string): TaskResult {
  return requestApi("post", "/projects/{project_id}/tasks/{task_id}/clear_escalation", {
    path: { project_id: projectId, task_id: taskId },
  });
}

export function resolveCase(projectId: string, taskId: string, resolution: string): TaskResult {
  return requestApi("post", "/projects/{project_id}/tasks/{task_id}/resolve", {
    path: { project_id: projectId, task_id: taskId },
    body: { resolution },
  });
}

export function sendCaseReply(projectId: string, taskId: string, body: string): TaskResult {
  return requestApi("post", "/projects/{project_id}/tasks/{task_id}/send_reply", {
    path: { project_id: projectId, task_id: taskId },
    body: { body },
  });
}

export function raiseCase(projectId: string, input: RaiseCaseInput): TaskResult {
  return requestApi("post", "/projects/{project_id}/cases", {
    path: { project_id: projectId },
    body: input,
  });
}

export function linkTasks(
  projectId: string,
  taskId: string,
  toTaskId: string,
  kind: ProjectTaskLinkKind,
): Promise<{ link: ProjectTaskLink }> {
  return requestApi("post", "/projects/{project_id}/tasks/{task_id}/links", {
    path: { project_id: projectId, task_id: taskId },
    body: { toTaskId, kind },
  });
}

export function unlinkTasks(projectId: string, taskId: string, linkId: string): Promise<unknown> {
  return requestApi("delete", "/projects/{project_id}/tasks/{task_id}/links/{link_id}", {
    path: { project_id: projectId, task_id: taskId, link_id: linkId },
  });
}

export function answerStandup(
  projectId: string,
  taskId: string,
  input: AnswerStandupInput,
): TaskResult {
  return requestApi("post", "/projects/{project_id}/tasks/{task_id}/answer_standup", {
    path: { project_id: projectId, task_id: taskId },
    body: input,
  });
}

export function getStandupDraft(projectId: string, taskId: string): Promise<AnswerStandupInput> {
  return requestApi("get", "/projects/{project_id}/tasks/{task_id}/standup_draft", {
    path: { project_id: projectId, task_id: taskId },
  });
}

export function getStandupSettings(projectId: string): Promise<StandupSettings> {
  return requestApi("get", "/projects/{project_id}/standup", { path: { project_id: projectId } });
}

export function setStandupSettings(
  projectId: string,
  settings: StandupSettings,
): Promise<StandupSettings> {
  return requestApi("patch", "/projects/{project_id}/standup", {
    path: { project_id: projectId },
    body: settings,
  });
}

export function getProjectTaskThread(
  projectId: string,
  taskId: string,
): Promise<ProjectTaskThreadResponse> {
  return requestApi("get", "/projects/{project_id}/tasks/{task_id}/thread", {
    path: { project_id: projectId, task_id: taskId },
  });
}

export function getWorkspaceTeamDirectory(
  workspaceId: string,
): Promise<WorkspaceTeamDirectoryResponse> {
  return requestApi("get", "/workspaces/{workspace_id}/team_directory", {
    path: { workspace_id: workspaceId },
  });
}

export function getWorkspaceTeam(workspaceId: string): Promise<WorkspaceTeamResponse> {
  return requestApi("get", "/workspaces/{workspace_id}/team", {
    path: { workspace_id: workspaceId },
  });
}

export function updateWorkspaceTeammate(
  workspaceId: string,
  teammateId: string,
  input: UpdateWorkspaceTeammateInput,
): Promise<WorkspaceTeammate> {
  return requestApi("patch", "/workspaces/{workspace_id}/team/{teammate_id}", {
    path: { workspace_id: workspaceId, teammate_id: teammateId },
    body: input,
  });
}

export function decideHire(
  workspaceId: string,
  teammateId: string,
  decision: "approve" | "reject",
): Promise<WorkspaceTeamResponse> {
  return requestApi("post", "/workspaces/{workspace_id}/team/{teammate_id}/decision", {
    path: { workspace_id: workspaceId, teammate_id: teammateId },
    body: { decision },
  });
}

export function proposeHire(
  workspaceId: string,
  input: ProposeHireInput,
): Promise<WorkspaceTeammate> {
  return requestApi("post", "/workspaces/{workspace_id}/hires", {
    path: { workspace_id: workspaceId },
    body: input,
  });
}

export function listInitiatives(workspaceId: string): Promise<InitiativeListResponse> {
  return requestApi("get", "/workspaces/{workspace_id}/initiatives", {
    path: { workspace_id: workspaceId },
  });
}

export function createInitiative(
  workspaceId: string,
  input: CreateInitiativeInput,
): Promise<Initiative> {
  return requestApi("post", "/workspaces/{workspace_id}/initiatives", {
    path: { workspace_id: workspaceId },
    body: input,
  });
}

export function updateInitiative(
  workspaceId: string,
  initiativeId: string,
  input: UpdateInitiativeInput,
): Promise<Initiative> {
  return requestApi("patch", "/workspaces/{workspace_id}/initiatives/{initiative_id}", {
    path: { workspace_id: workspaceId, initiative_id: initiativeId },
    body: input,
  });
}

export function deleteInitiative(workspaceId: string, initiativeId: string): Promise<unknown> {
  return requestApi("delete", "/workspaces/{workspace_id}/initiatives/{initiative_id}", {
    path: { workspace_id: workspaceId, initiative_id: initiativeId },
  });
}

export function listWorkspaceTasks(
  workspaceId: string,
  ownerTeammateId?: string,
): Promise<WorkTaskListResponse> {
  return requestApi("get", "/workspaces/{workspace_id}/tasks", {
    path: { workspace_id: workspaceId },
    query: { owner_teammate_id: ownerTeammateId },
  });
}

export function listMyTasks(includeDone = false): Promise<WorkTaskListResponse> {
  return requestApi("get", "/attention/tasks", {
    query: { include_done: includeDone ? "true" : undefined },
  });
}

export function getWorkInbox(): Promise<WorkInboxResponse> {
  return requestApi("get", "/attention/inbox");
}

export function getWorkCosts(workspaceId: string, period?: string): Promise<WorkCostsResponse> {
  return requestApi("get", "/workspaces/{workspace_id}/costs", {
    path: { workspace_id: workspaceId },
    query: { period },
  });
}

export function getWorkRails(workspaceId: string, hours = 24): Promise<WorkRailsResponse> {
  return requestApi("get", "/workspaces/{workspace_id}/rails", {
    path: { workspace_id: workspaceId },
    query: { hours },
  });
}

export function saveTeamTemplate(
  workspaceId: string,
  input: SaveTeamTemplateInput,
): Promise<Template> {
  return requestApi("post", "/workspaces/{workspace_id}/save_team_template", {
    path: { workspace_id: workspaceId },
    body: input,
  });
}

export function startOnboarding(input: StartOnboardingInput): Promise<OnboardingState> {
  return requestApi("post", "/workspaces/onboarding/start", { body: input });
}

export function getWorkspaceSetup(workspaceId: string): Promise<OnboardingState> {
  return requestApi("get", "/workspaces/{workspace_id}/setup", {
    path: { workspace_id: workspaceId },
  });
}

export function startWorkspaceSetup(workspaceId: string): Promise<OnboardingState> {
  return requestApi("post", "/workspaces/{workspace_id}/setup", {
    path: { workspace_id: workspaceId },
  });
}

export function reviseSetupPlan(
  workspaceId: string,
  plan: SetupPlan,
  expectedRevision: number | null,
): Promise<SetupPlanState> {
  return requestApi("patch", "/workspaces/{workspace_id}/setup", {
    path: { workspace_id: workspaceId },
    body: { plan, expectedRevision },
  });
}

export function approveSetupPlan(workspaceId: string, revision: number): Promise<SetupPlanState> {
  return requestApi("post", "/workspaces/{workspace_id}/setup/approve", {
    path: { workspace_id: workspaceId },
    body: { revision },
  });
}

export function archiveSetup(workspaceId: string): Promise<unknown> {
  return requestApi("post", "/workspaces/{workspace_id}/setup/archive", {
    path: { workspace_id: workspaceId },
  });
}

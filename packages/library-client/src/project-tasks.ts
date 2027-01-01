import type {
  AnswerUserQuestionsInput,
  CreateProjectTaskInput,
  ProjectFlow,
  ProjectTask,
  ProjectTaskDetailResponse,
  ProjectTaskListResponse,
  ResolveProjectTaskToolApprovalInput,
  UpdateProjectTaskInput,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "./openapi-client.js";

export async function listProjectTasks(projectId: string): Promise<ProjectTaskListResponse> {
  return requestApi("get", "/projects/{project_id}/tasks", { path: { project_id: projectId } });
}

export async function getProjectTask(
  projectId: string,
  taskId: string,
): Promise<ProjectTaskDetailResponse> {
  return requestApi("get", "/projects/{project_id}/tasks/{task_id}", {
    path: { project_id: projectId, task_id: taskId },
  });
}

export async function createProjectTask(
  projectId: string,
  input: CreateProjectTaskInput,
): Promise<{ task: ProjectTask }> {
  return requestApi("post", "/projects/{project_id}/tasks", {
    path: { project_id: projectId },
    body: input,
  });
}

export async function updateProjectTask(
  projectId: string,
  taskId: string,
  input: UpdateProjectTaskInput,
): Promise<{ task: ProjectTask }> {
  return requestApi("patch", "/projects/{project_id}/tasks/{task_id}", {
    path: { project_id: projectId, task_id: taskId },
    body: input,
  });
}

export async function startProjectTask(
  projectId: string,
  taskId: string,
): Promise<{ task: ProjectTask }> {
  return requestApi("post", "/projects/{project_id}/tasks/{task_id}/start", {
    path: { project_id: projectId, task_id: taskId },
  });
}

export async function acceptProjectTask(
  projectId: string,
  taskId: string,
): Promise<{ task: ProjectTask }> {
  return requestApi("post", "/projects/{project_id}/tasks/{task_id}/accept", {
    path: { project_id: projectId, task_id: taskId },
  });
}

async function sendTaskInteraction(
  projectId: string,
  taskId: string,
  interaction: (detail: ProjectTaskDetailResponse) => {
    toolName: string;
    response: Record<string, unknown>;
  },
): Promise<{ task: ProjectTask }> {
  const detail = await getProjectTask(projectId, taskId);
  const responseId = detail.task.runId;

  if (!responseId) {
    throw new Error("This task has no response waiting for input");
  }

  const { toolName, response } = interaction(detail);

  await requestApi("post", "/responses/{response_id}/input", {
    path: { response_id: responseId },
    body: {
      input: [{ type: "interaction_response", tool_name: toolName, response }],
    },
  });

  return { task: (await getProjectTask(projectId, taskId)).task };
}

export function answerProjectTaskQuestions(
  projectId: string,
  taskId: string,
  input: AnswerUserQuestionsInput,
): Promise<{ task: ProjectTask }> {
  return sendTaskInteraction(projectId, taskId, () => ({ toolName: "ask_user", response: input }));
}

export function resolveProjectTaskToolApproval(
  projectId: string,
  taskId: string,
  input: ResolveProjectTaskToolApprovalInput,
): Promise<{ task: ProjectTask }> {
  return sendTaskInteraction(projectId, taskId, (detail) => ({
    toolName: detail.pendingApproval?.toolName ?? "tool_approval",
    response: input,
  }));
}

export async function deleteProjectTask(projectId: string, taskId: string): Promise<void> {
  await requestApi("delete", "/projects/{project_id}/tasks/{task_id}", {
    path: { project_id: projectId, task_id: taskId },
  });
}

export async function setProjectFlow(
  projectId: string,
  flow: ProjectFlow | null,
): Promise<{ flow: ProjectFlow | null }> {
  return requestApi("patch", "/projects/{project_id}/flow", {
    path: { project_id: projectId },
    body: { flow },
  });
}

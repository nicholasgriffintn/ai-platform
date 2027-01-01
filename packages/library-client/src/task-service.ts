import type {
  AdminTaskDetail,
  AdminTasksResponse,
  AdminTaskView,
  ListTasksResponse,
  TaskDetail,
  CreateTaskResponse,
  TaskMessage,
  TriggerMemorySynthesisRequest,
  MemorySynthesis,
  GetMemorySynthesisResponse,
  ListPage,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "./openapi-client.js";

class TaskService {
  private static instance: TaskService;

  private constructor() {}

  public static getInstance(): TaskService {
    if (!TaskService.instance) {
      TaskService.instance = new TaskService();
    }

    return TaskService.instance;
  }

  public async listTasks(): Promise<ListTasksResponse> {
    try {
      return await requestApi("get", "/tasks");
    } catch (error) {
      console.error("Error listing tasks:", error);
      throw error;
    }
  }

  public listAdminTasks(view: AdminTaskView, taskType?: string): Promise<AdminTasksResponse> {
    return requestApi("get", "/admin/tasks", { query: { view, task_type: taskType } });
  }

  public async getAdminTask(taskId: string): Promise<AdminTaskDetail> {
    return await requestApi("get", "/admin/tasks/{task_id}", { path: { task_id: taskId } });
  }

  public actOnAdminTask(taskId: string, action: "retry" | "cancel"): Promise<AdminTaskDetail> {
    return requestApi(
      "post",
      action === "retry" ? "/admin/tasks/{task_id}/retry" : "/admin/tasks/{task_id}/cancel",
      { path: { task_id: taskId } },
    );
  }

  public async getTask(taskId: string): Promise<TaskDetail> {
    try {
      return await requestApi("get", "/tasks/{task_id}", { path: { task_id: taskId } });
    } catch (error) {
      console.error("Error fetching task:", error);
      throw error;
    }
  }

  public async cancelTask(taskId: string): Promise<TaskMessage> {
    try {
      return await requestApi("post", "/tasks/{task_id}/cancel", { path: { task_id: taskId } });
    } catch (error) {
      console.error("Error cancelling task:", error);
      throw error;
    }
  }

  public async triggerMemorySynthesis(
    data?: TriggerMemorySynthesisRequest,
  ): Promise<CreateTaskResponse> {
    try {
      return await requestApi("post", "/memory/syntheses", { body: data || {} });
    } catch (error) {
      console.error("Error triggering memory synthesis:", error);
      throw error;
    }
  }

  public async getActiveSynthesis(): Promise<GetMemorySynthesisResponse> {
    try {
      const page = await requestApi("get", "/memory/syntheses", { query: { active: "true" } });

      return { synthesis: page.data[0] };
    } catch (error) {
      console.error("Error fetching memory synthesis:", error);
      throw error;
    }
  }

  public async getSynthesisHistory(limit = 10): Promise<ListPage<MemorySynthesis>> {
    try {
      return await requestApi("get", "/memory/syntheses", { query: { limit } });
    } catch (error) {
      console.error("Error fetching synthesis history:", error);
      throw error;
    }
  }
}

export const taskService = TaskService.getInstance();

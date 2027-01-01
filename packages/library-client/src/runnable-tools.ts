import type { RunnableTool, RunnableToolResponse } from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "./openapi-client.js";

export function fetchRunnableTool(id: string): Promise<RunnableTool> {
  return requestApi("get", "/tools/{tool_id}", { path: { tool_id: id } });
}

export function executeRunnableTool(
  id: string,
  formData: Record<string, unknown>,
  projectId?: string,
): Promise<RunnableToolResponse> {
  return requestApi("post", "/tools/{tool_id}/execute", {
    path: { tool_id: id },
    query: { project_id: projectId },
    body: formData,
  });
}

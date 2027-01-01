import type {
  McpAppCallToolResult,
  McpAppEntryOpenRequest,
  McpAppToolCallRequest,
  McpAppView,
  RemoteAppListResponse,
  AppSettingsResponse,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "./openapi-client.js";

export async function callMcpAppTool(
  request: McpAppToolCallRequest,
): Promise<McpAppCallToolResult> {
  return requestApi("post", "/tools/mcp_calls", { body: request });
}

export async function openMcpAppEntry(request: McpAppEntryOpenRequest): Promise<McpAppView> {
  return requestApi("post", "/capabilities/remote_app_views", { body: request });
}

export async function fetchRemoteApps(): Promise<RemoteAppListResponse> {
  return requestApi("get", "/capabilities/remote_apps");
}

export async function setAppEnabled(appId: string, enabled: boolean): Promise<AppSettingsResponse> {
  return requestApi("put", "/capabilities/apps/{app_id}", {
    path: { app_id: appId },
    body: { enabled },
  });
}

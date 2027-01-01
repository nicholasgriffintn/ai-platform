import {
  mcpOAuthStartResponseSchema,
  type McpConnection,
  type McpConnectionInput,
  type McpOAuthStartInput,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi, listApiItems } from "./openapi-client.js";

export function listMcpConnections(): Promise<McpConnection[]> {
  return listApiItems("/tools/mcp_connections");
}

export async function createMcpConnection(input: McpConnectionInput): Promise<McpConnection> {
  return requestApi("post", "/tools/mcp_connections", { body: input });
}

export async function deleteMcpConnection(id: string): Promise<void> {
  await requestApi("delete", "/tools/mcp_connections/{connection_id}", {
    path: { connection_id: id },
  });
}

export async function startMcpOAuthConnection(
  input: McpOAuthStartInput,
): Promise<{ authorizationUrl: string }> {
  return mcpOAuthStartResponseSchema.parse(
    await requestApi("post", "/tools/mcp_connections/authorise", { body: input }),
  );
}

import {
  createMcpHandler,
  ProtocolError,
  Server,
  type CallToolResult,
  type Tool,
} from "@modelcontextprotocol/server";
import { toJsonRpcError } from "@ngriffin_uk/polychat-utility-server/json-rpc";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";

import {
  callMcpPortTool,
  callWorkMcpTool,
  listMcpPortTools,
  listWorkMcpTools,
  type McpPortToolCall,
} from "./tools";
import type { WorkRunAccess } from "./work-access";

const MCP_SERVER_INFO = { name: "polychat", version: "1.0.0" } as const;

interface McpPort {
  instructions: string;
  listTools: () => Tool[] | Promise<Tool[]>;
  callTool: (call: McpPortToolCall) => Promise<CallToolResult>;
}

async function answer<T>(run: () => T | Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const { code, message, data } = toJsonRpcError(error);

    throw new ProtocolError(code, message, data);
  }
}

function createPortServer(port: McpPort, appUrl: string): Server {
  const server = new Server(MCP_SERVER_INFO, {
    capabilities: { tools: {} },
    instructions: port.instructions,
  });

  server.setRequestHandler("tools/list", () =>
    answer(async () => ({ tools: await port.listTools() })),
  );
  server.setRequestHandler("tools/call", ({ params }) =>
    answer(() => port.callTool({ name: params.name, arguments: params.arguments, appUrl })),
  );

  return server;
}

function servePort(request: Request, body: unknown, port: McpPort): Promise<Response> {
  const appUrl = new URL(request.url).origin;

  return createMcpHandler(() => createPortServer(port, appUrl)).fetch(request, {
    parsedBody: body,
  });
}

export function handleMcpRequest(
  context: ServiceContext,
  request: Request,
  body?: unknown,
): Promise<Response> {
  return servePort(request, body, {
    instructions:
      "Polychat's tools and the person's teammates, under the API key owner's authority. Tools that change shared state, send, spend or delete wait for approval in Polychat rather than running from here.",
    listTools: () => listMcpPortTools(context),
    callTool: (call) => callMcpPortTool(context, call),
  });
}

export function handleWorkMcpRequest(
  context: ServiceContext,
  access: WorkRunAccess,
  request: Request,
  body: unknown,
): Promise<Response> {
  return servePort(request, body, {
    instructions:
      "Polychat Work for the teammate you are acting as: read and update tasks, post to their threads, raise cases, ask for review, and use the workspace's documents and memory. Anything that needs a person waits in their Inbox.",
    listTools: () => listWorkMcpTools(access),
    callTool: (call) => callWorkMcpTool(context, access, call),
  });
}

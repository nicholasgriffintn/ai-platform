import { errorResponseSchema, jsonRpcResponseSchema } from "@ngriffin_uk/polychat-schemas";
import { parseBearerToken } from "@ngriffin_uk/polychat-utility-server/http";
import { Hono } from "hono";
import z from "zod/v4";

import { createServiceContext } from "~/infrastructure/context/serviceContext";
import { defineSingleton } from "~/infrastructure/http/resource";
import { UserRepository } from "~/modules/user/infrastructure/UserRepository";

import { handleMcpRequest, handleWorkMcpRequest } from "../application/server";
import { resolveWorkRunAccess } from "../application/work-access";

const app = new Hono();
const mcpRequestSchema = z.record(z.string(), z.unknown());
const mcpResponses = {
  200: { description: "JSON-RPC response, or an event stream", schema: jsonRpcResponseSchema },
  202: { description: "Notifications accepted" },
};

defineSingleton(app, { tags: ["mcp"] }, (endpoint) => {
  endpoint
    .create({
      auth: true,
      summary: "Polychat as an MCP server",
      description:
        "Streamable HTTP endpoint for MCP clients such as Claude, ChatGPT and Codex. Authenticate with a Polychat API key. tools/list offers the tools you can run in Polychat plus one tool per teammate; tools/call runs them under your authority, and anything that needs approval waits for you in Polychat.",
      bodySchema: mcpRequestSchema,
      responses: mcpResponses,
      handler: ({ serviceContext, body, raw }) =>
        handleMcpRequest(serviceContext, raw.req.raw, body),
    })
    .read({
      auth: true,
      summary: "Open an MCP event stream",
      description:
        "Polychat sends no server-initiated MCP messages, so this answers 405 as Streamable HTTP allows.",
      responses: { 405: { description: "No server stream", schema: errorResponseSchema } },
      handler: ({ serviceContext, raw }) => handleMcpRequest(serviceContext, raw.req.raw),
    });
});

defineSingleton(app, { tags: ["mcp"], path: "/work" }, (endpoint) => {
  endpoint.create({
    auth: false,
    summary: "Polychat Work as an MCP server for one task run",
    description:
      "Streamable HTTP endpoint a coding agent on a member's desktop uses while it runs a Work task. Authenticate with the short-lived run token Polychat gave that run; it reaches only the Work tools for that task's project, as that teammate.",
    bodySchema: mcpRequestSchema,
    responses: {
      ...mcpResponses,
      401: { description: "Missing or expired run token", schema: errorResponseSchema },
    },
    handler: async ({ serviceContext, body, raw }) => {
      const access = await resolveWorkRunAccess(
        serviceContext,
        parseBearerToken(raw.req.header("authorization")) ?? null,
      );
      const user = access
        ? await serviceContext.repositories.get(UserRepository).getUserById(access.userId)
        : null;

      if (!access || !user) {
        return raw.json(
          { error: "This run token is missing or has expired", type: "AUTHENTICATION_ERROR" },
          401,
        );
      }

      return handleWorkMcpRequest(
        createServiceContext({ env: serviceContext.env, user }),
        access,
        raw.req.raw,
        body,
      );
    },
  });
});

export default app;

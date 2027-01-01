import {
  succeededResponseSchema,
  browserScopeQuerySchema,
  listPageOf,
  savedToolConfigurationSchema,
  savedToolConfigurationsResponseSchema,
  modelToolIdSchema,
  runnableToolExecuteRequestSchema,
  runnableToolResponseSchema,
  runnableToolSchema,
  toolsResponseSchema,
  saveToolConfigurationSchema,
  mcpConnectionInputSchema,
  mcpConnectionSchema,
  mcpConnectionListSchema,
  mcpAppCallToolResultSchema,
  mcpAppFrameQuerySchema,
  mcpAppToolCallRequestSchema,
  mcpClientMetadataDocumentSchema,
  mcpOAuthCallbackQuerySchema,
  mcpOAuthStartInputSchema,
  mcpOAuthStartResponseSchema,
} from "@ngriffin_uk/polychat-schemas";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { Hono } from "hono";
import z from "zod/v4";

import { defineResource } from "~/infrastructure/http/resource";
import { createRouteLogger } from "~/middleware/loggerMiddleware";
import { runToolDirectly } from "~/modules/tools/application/direct-run";
import { callMcpAppTool } from "~/modules/tools/application/mcp-app-calls";
import {
  isFramedRequest,
  MCP_APP_FRAME_CLEARED_HEADERS,
  renderMcpAppFrame,
} from "~/modules/tools/application/mcp-app-frame";
import {
  createMcpConnection,
  deleteMcpConnection,
  listMcpConnections,
} from "~/modules/tools/application/mcp-connections";
import {
  completeMcpOAuthConnection,
  mcpClientMetadataDocument,
  mcpOAuthReturnUrl,
  startMcpOAuthConnection,
} from "~/modules/tools/application/mcp-oauth-connections";
import {
  listModelToolConfigurations,
  saveModelToolConfiguration,
} from "~/modules/tools/application/modelToolConfigurations";
import { getRunnableTool } from "~/modules/tools/application/runnable";
import { getScopedAvailableTools } from "~/modules/tools/application/toolsOperations";
import { projectScopeQuerySchema } from "~/modules/workspaces/application/access";

const app = new Hono();
const routeLogger = createRouteLogger("tools");
const toolParamsSchema = z.object({ tool_id: z.string().min(1) });
const configurableToolParamsSchema = z.object({ tool_id: modelToolIdSchema });
const connectionParamsSchema = z.object({ connection_id: z.string().min(1) });

defineResource(app, { idParam: "tool_id", tags: ["tools"] }, (tools) => {
  tools
    .list({
      auth: "user-or-anonymous",
      cache: "no-store",
      summary: "List tools",
      description: "The tools available in the caller's scope, or a project's or workspace's.",
      querySchema: browserScopeQuerySchema,
      responses: { 200: { description: "Tools", schema: toolsResponseSchema } },
      handler: async ({ serviceContext, query }) =>
        listPageOf(
          await getScopedAvailableTools(serviceContext, query.project_id, query.workspace_id),
          (tool) => tool.id,
        ),
    })
    .read({
      auth: "user-or-anonymous",
      summary: "Get a runnable tool",
      description:
        "Returns a tool with a form derived from its input schema, so it can be run from the interface instead of by a model.",
      paramSchema: toolParamsSchema,
      responses: { 200: { description: "Runnable tool", schema: runnableToolSchema } },
      handler: async ({ params }) => {
        const tool = getRunnableTool(params.tool_id);

        if (!tool) {
          throw new AssistantError("Tool not found", ErrorType.NOT_FOUND, 404);
        }

        return tool;
      },
    })
    .action("execute", {
      auth: true,
      summary: "Run a tool",
      description: "Runs a tool with the submitted form values and stores the result as an output.",
      paramSchema: toolParamsSchema,
      querySchema: projectScopeQuerySchema,
      bodySchema: runnableToolExecuteRequestSchema,
      responses: { 200: { description: "Tool result", schema: runnableToolResponseSchema } },
      handler: ({ body, params, query, raw, serviceContext }) =>
        runToolDirectly({
          context: serviceContext,
          toolId: params.tool_id,
          args: body,
          appUrl: new URL(raw.req.url).origin,
          platform: "tool-run",
          projectId: query.project_id,
        }),
    });

  tools.collection("mcp_calls", "call_id").create({
    auth: true,
    summary: "Run a read-only MCP tool from an app view",
    description:
      "Lets an MCP app rendered in a conversation refresh its data. Only tools the integration marks read-only run here; anything that changes something has to go through the conversation so it can ask first.",
    bodySchema: mcpAppToolCallRequestSchema,
    responses: { 200: { description: "The tool result", schema: mcpAppCallToolResultSchema } },
    handler: ({ serviceContext, body }) => callMcpAppTool(serviceContext, body),
  });

  tools.collection("mcp_app_frames", "frame_id").view("document", {
    auth: false,
    cache: "no-store",
    summary: "The sandbox page an MCP app view runs in",
    description:
      "A fixed page on its own origin that receives an app view's HTML from Polychat and runs it under a policy built from the view's declared domains, so views never inherit Polychat's own page policy. It only renders inside a frame on Polychat.",
    querySchema: mcpAppFrameQuerySchema,
    responses: {
      200: { description: "The sandbox page", mediaTypes: ["text/html"] },
      403: { description: "Not framed" },
    },
    handler: async ({ query, raw, serviceContext }) => {
      if (!isFramedRequest(raw.req.header("Sec-Fetch-Dest"))) {
        return raw.text("This page only opens inside Polychat.", 403);
      }

      const frame = renderMcpAppFrame(serviceContext, query.csp);

      for (const name of MCP_APP_FRAME_CLEARED_HEADERS) {
        raw.header(name, undefined);
      }

      for (const [name, value] of Object.entries(frame.headers)) {
        raw.header(name, value);
      }

      return raw.body(frame.body, 200);
    },
  });

  tools.singleton("configuration").update({
    auth: true,
    summary: "Save a tool's configuration",
    description: "Validates and saves model-tool configuration for the caller.",
    paramSchema: configurableToolParamsSchema,
    bodySchema: saveToolConfigurationSchema,
    responses: { 200: { description: "The configuration", schema: savedToolConfigurationSchema } },
    handler: ({ body, params, serviceContext, user }) =>
      saveModelToolConfiguration(
        serviceContext,
        { type: "user", id: user.id },
        params.tool_id,
        body.configuration,
      ),
  });

  tools.collection("configurations", "configuration_id").list({
    auth: true,
    summary: "List tool configurations",
    description: "Saved model-tool configuration for the caller.",
    responses: {
      200: { description: "Configurations", schema: savedToolConfigurationsResponseSchema },
    },
    handler: ({ serviceContext, user }) =>
      listModelToolConfigurations(serviceContext, { type: "user", id: user.id }),
  });

  tools
    .collection("mcp_connections", "connection_id")
    .list({
      auth: true,
      cache: "no-store",
      summary: "List MCP connections",
      responses: { 200: { description: "Connections", schema: mcpConnectionListSchema } },
      handler: ({ serviceContext }) => listMcpConnections(serviceContext),
    })
    .create({
      auth: true,
      cache: "no-store",
      summary: "Connect an MCP server",
      bodySchema: mcpConnectionInputSchema,
      responses: { 200: { description: "The connection", schema: mcpConnectionSchema } },
      handler: ({ serviceContext, body }) => createMcpConnection(serviceContext, body),
    })
    .delete({
      auth: true,
      cache: "no-store",
      summary: "Remove an MCP connection",
      paramSchema: connectionParamsSchema,
      responses: { 200: { description: "Done", schema: succeededResponseSchema } },
      handler: ({ serviceContext, params }) =>
        deleteMcpConnection(serviceContext, params.connection_id),
    })
    .collectionAction("authorise", {
      auth: true,
      cache: "no-store",
      summary: "Start signing in to an MCP server",
      bodySchema: mcpOAuthStartInputSchema,
      responses: {
        200: { description: "Where to send the browser", schema: mcpOAuthStartResponseSchema },
      },
      handler: ({ serviceContext, body }) => startMcpOAuthConnection(serviceContext, body),
    })
    .view("client-metadata.json", {
      auth: false,
      summary: "Polychat's OAuth client metadata",
      description:
        "The Client ID Metadata Document MCP authorisation servers fetch to identify Polychat. Its URL is the client_id.",
      responses: {
        200: { description: "Client metadata", schema: mcpClientMetadataDocumentSchema },
      },
      handler: async ({ raw, serviceContext }) =>
        raw.json(mcpClientMetadataDocument(serviceContext)),
    })
    .view("callback", {
      auth: false,
      cache: "no-store",
      summary: "Finish signing in to an MCP server",
      description: "The OAuth redirect target. Sends the browser back to Polychat.",
      querySchema: mcpOAuthCallbackQuerySchema,
      responses: { 302: { description: "Back to Polychat" } },
      handler: async ({ query, raw, serviceContext }) => {
        let connected = false;

        try {
          connected = (await completeMcpOAuthConnection(serviceContext, query)).connected;
        } catch (error) {
          routeLogger.warn("MCP sign-in could not be completed", { error });
        }

        return raw.redirect(mcpOAuthReturnUrl(serviceContext, connected ? "connected" : "failed"));
      },
    });
});

export default app;

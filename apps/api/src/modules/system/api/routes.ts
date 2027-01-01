import { statusResponseSchema } from "@ngriffin_uk/polychat-schemas";
import { Scalar } from "@scalar/hono-api-reference";
import type { Hono } from "hono";
import z from "zod/v4";

import { addRoute } from "~/infrastructure/http/routeBuilder";
import { readDetailedStatus, readStatus } from "~/modules/system/application/health";
import { createOpenApiHandler } from "~/openapi/document";
import type { IEnv } from "~/types";

export function registerSystemRoutes(app: Hono<{ Bindings: IEnv }>): void {
  addRoute(app, "get", "/", {
    tags: ["system"],
    middleware: [
      Scalar({
        pageTitle: "Polychat API Reference",
        theme: "saturn",
        url: "/openapi",
        orderSchemaPropertiesBy: "alpha",
        showSidebar: true,
        defaultOpenFirstTag: false,
        hideClientButton: true,
        hideDarkModeToggle: false,
        hideModels: true,
        hideModelNames: true,
        hideTestRequestButton: false,
        showDeveloperTools: "never",
        // @ts-ignore: types are out of date
        showToolbar: "never",
        operationTitleSource: "summary",
        persistAuth: false,
        telemetry: false,
        default: false,
        layout: "modern",
        isEditable: false,
        documentDownloadType: "both",
        hideSearch: false,
        showOperationId: false,
        withDefaultFonts: true,
        defaultOpenAllTags: false,
        expandAllModelSections: false,
        expandAllParameters: true,
        expandAllResponses: false,
        expandAllSchemaProperties: false,
        maxVisibleRequestBodyProperties: 12,
        schemaKeyboardNav: false,
        orderRequiredPropertiesFirst: true,
        _integration: "hono",
        modelsSectionLabel: "Models",
        slug: "polychat",
        title: "Polychat",
      }),
    ],
    responses: { 200: { description: "The API reference", mediaTypes: ["text/html"] } },
    handler: async ({ raw }) => raw.body(null),
  });

  addRoute(app, "get", "/openapi", {
    tags: ["system"],
    summary: "Read the OpenAPI document",
    responses: {
      200: { description: "The OpenAPI document", schema: z.record(z.string(), z.unknown()) },
    },
    middleware: [createOpenApiHandler(app)],
    handler: async ({ raw }) => raw.body(null),
  });

  addRoute(app, "get", "/status", {
    tags: ["system"],
    description: "Check if the API is running with optional health information",
    querySchema: z.object({
      detailed: z.enum(["true", "false"]).optional().default("false"),
    }),
    responses: {
      200: { description: "API is running", schema: statusResponseSchema },
      503: { description: "API is unhealthy", schema: statusResponseSchema },
    },
    handler: async ({ query, raw }) => {
      if (query.detailed !== "true") {
        return readStatus(raw.env);
      }

      const { healthy, response } = await readDetailedStatus(raw.env);

      return raw.json(response, healthy ? 200 : 503);
    },
  });
}

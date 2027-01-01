import type { Hono } from "hono";
import { generateSpecs, openAPIRouteHandler, type GenerateSpecOptions } from "hono-openapi";

import { API_LOCAL_HOST, API_PROD_HOST } from "~/config/app";
import type { IEnv } from "~/types";

import { apiInfoDescription } from "./content/apiDescription";
import { tagDescriptions } from "./documentation";

type ApiApp = Hono<{ Bindings: IEnv }>;

export type OpenApiDocument = Awaited<ReturnType<typeof generateSpecs>>;

const documentOptions: Partial<GenerateSpecOptions> = {
  ignoreClosedOutputs: true,
  documentation: {
    info: {
      title: "Polychat API",
      version: "0.0.1",
      description: apiInfoDescription,
    },
    tags: Object.entries(tagDescriptions).map(([name, description]) => ({ name, description })),
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
      },
    },
    security: [{ bearerAuth: [] }],
    servers: [
      { url: `https://${API_PROD_HOST}`, description: "production" },
      { url: `http://${API_LOCAL_HOST}`, description: "development" },
    ],
  },
};

export function createOpenApiHandler(app: ApiApp) {
  return openAPIRouteHandler(app, documentOptions);
}

export function generateOpenApiDocument(app: ApiApp): Promise<OpenApiDocument> {
  return generateSpecs(app, documentOptions);
}

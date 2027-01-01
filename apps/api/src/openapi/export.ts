import { Hono } from "hono";

import { registerApiRoutes } from "~/app";
import { registerSystemRoutes } from "~/modules/system/api/routes";
import type { IEnv } from "~/types";

import { assertCompleteDocument } from "./completeness";
import { generateOpenApiDocument, type OpenApiDocument } from "./document";

export async function exportOpenApiDocument(): Promise<OpenApiDocument> {
  const app = new Hono<{ Bindings: IEnv }>();

  registerSystemRoutes(app);
  registerApiRoutes(app);

  const document = await generateOpenApiDocument(app);

  assertCompleteDocument(document);

  return document;
}

import {
  sandboxPreviewAuthorisationResponseSchema,
  SANDBOX_PREVIEW_AUTHORISATION_PATH,
  sandboxPreviewAuthorisationRequestSchema,
} from "@ngriffin_uk/polychat-schemas";
import type { Hono } from "hono";

import { addRoute, INTERNAL_ROUTE_TAG } from "~/infrastructure/http/routeBuilder";
import { authoriseSandboxPreview } from "~/modules/sandbox/application/previews";
import type { IEnv } from "~/types";

export function registerSandboxPreviewAuthorisationRoute(app: Hono<{ Bindings: IEnv }>): void {
  addRoute(app, "post", SANDBOX_PREVIEW_AUTHORISATION_PATH, {
    tags: [INTERNAL_ROUTE_TAG],
    auth: "service",
    serviceScope: "sandbox-preview:authorise",
    bodySchema: sandboxPreviewAuthorisationRequestSchema,
    responses: {
      200: {
        description: "Preview authorisation",
        schema: sandboxPreviewAuthorisationResponseSchema,
      },
    },
    handler: async ({ body, raw, serviceContext }) => {
      const response = await authoriseSandboxPreview({
        env: serviceContext.env,
        request: body,
      });

      raw.header("Cache-Control", "no-store");

      return response;
    },
  });
}

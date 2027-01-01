import { Hono } from "hono";
import z from "zod/v4";

import { addRoute } from "~/infrastructure/http/routeBuilder";
import { handleRecipeWebhook } from "~/modules/webhooks/application/recipe-webhook";
import type { IEnv } from "~/types";

const app = new Hono<{ Bindings: IEnv }>();

addRoute(app, "post", "/:token", {
  tags: ["webhooks"],
  summary: "Trigger a recipe from its webhook URL",
  paramSchema: z.object({ token: z.string() }),
  responses: { 202: { description: "Accepted", mediaTypes: ["application/json"] } },
  handler: ({ params, raw, serviceContext }) =>
    handleRecipeWebhook(raw.req.raw, serviceContext.env, params.token),
});

export default app;

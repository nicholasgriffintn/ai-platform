import { Hono } from "hono";

import { addRoute } from "~/infrastructure/http/routeBuilder";
import { handleComposioWebhook } from "~/modules/webhooks/application/composio";
import type { IEnv } from "~/types";

const app = new Hono<{ Bindings: IEnv }>();

addRoute(app, "post", "/", {
  tags: ["webhooks"],
  summary: "Receive a Composio webhook",
  responses: { 200: { description: "Accepted", mediaTypes: ["application/json"] } },
  handler: ({ raw, serviceContext }) => handleComposioWebhook(raw.req.raw, serviceContext.env),
});

export default app;

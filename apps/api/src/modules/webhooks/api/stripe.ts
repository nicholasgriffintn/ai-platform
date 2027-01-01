import { Hono } from "hono";

import { addRoute } from "~/infrastructure/http/routeBuilder";
import { handleStripeWebhook } from "~/modules/subscription/application";
import type { IEnv } from "~/types";

const app = new Hono<{ Bindings: IEnv }>();

addRoute(app, "post", "/", {
  tags: ["webhooks"],
  summary: "Receive a Stripe webhook",
  responses: { 200: { description: "Accepted", mediaTypes: ["application/json"] } },
  handler: async ({ raw, serviceContext }) =>
    handleStripeWebhook(
      serviceContext.env,
      raw.req.header("stripe-signature"),
      await raw.req.text(),
    ),
});

export default app;

import { Hono } from "hono";
import z from "zod/v4";

import { addRoute } from "~/infrastructure/http/routeBuilder";
import { handleChannelWebhook } from "~/modules/webhooks/application/channels";

const app = new Hono();

addRoute(app, "post", "/:channel", {
  tags: ["webhooks"],
  summary: "Receive a channel webhook",
  paramSchema: z.object({ channel: z.string() }),
  responses: { 200: { description: "Accepted", mediaTypes: ["*/*"] } },
  handler: ({ raw }) => handleChannelWebhook(raw),
});

export default app;

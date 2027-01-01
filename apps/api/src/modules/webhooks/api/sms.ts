import { Hono } from "hono";
import z from "zod/v4";

import { addRoute } from "~/infrastructure/http/routeBuilder";
import { handleSmsAssistantWebhook } from "~/modules/webhooks/application/sms";

const app = new Hono();

addRoute(app, "post", "/:providerId/:providerSettingsId", {
  tags: ["webhooks"],
  summary: "Receive an SMS provider webhook",
  paramSchema: z.object({ providerId: z.string(), providerSettingsId: z.string() }),
  responses: { 200: { description: "Accepted", mediaTypes: ["*/*"] } },
  handler: ({ raw }) => handleSmsAssistantWebhook(raw),
});

export default app;

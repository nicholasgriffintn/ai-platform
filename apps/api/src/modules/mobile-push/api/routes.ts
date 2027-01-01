import {
  mobilePushDeviceSchema,
  deletedResponseSchema,
  mobilePushDeviceParamsSchema,
  registerMobilePushDeviceSchema,
} from "@ngriffin_uk/polychat-schemas";
import { Hono } from "hono";

import { defineResource } from "~/infrastructure/http/resource";
import { isApnsConfigured } from "~/modules/mobile-push/infrastructure/apns-client";
import { MobilePushRepository } from "~/modules/mobile-push/infrastructure/MobilePushRepository";

const app = new Hono();

defineResource(app, { idParam: "device_id", tags: ["devices"] }, (devices) => {
  devices
    .create({
      auth: true,
      summary: "Register an iOS push device",
      description:
        "Registering the same token again refreshes it. `deliverable` says whether this server can reach iPhones at all.",
      bodySchema: registerMobilePushDeviceSchema,
      responses: { 200: { description: "The registered device", schema: mobilePushDeviceSchema } },
      handler: async ({ body, serviceContext, user }) => {
        await serviceContext.repositories.get(MobilePushRepository).register(user.id, body);

        return {
          id: body.token,
          registered: true,
          deliverable:
            isApnsConfigured(serviceContext.env) &&
            serviceContext.env.APNS_TOPIC === body.appBundleId,
        };
      },
    })
    .delete({
      auth: true,
      summary: "Unregister an iOS push device",
      description: "The device id is the push token it registered with.",
      paramSchema: mobilePushDeviceParamsSchema,
      responses: { 200: { description: "Deleted", schema: deletedResponseSchema } },
      handler: async ({ params, serviceContext, user }) => {
        await serviceContext.repositories
          .get(MobilePushRepository)
          .unregister(user.id, params.device_id);

        return { deleted: true };
      },
    });
});

export default app;

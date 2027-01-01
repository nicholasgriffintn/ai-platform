import { addInfraUsage } from "@ngriffin_uk/polychat-ai-billing";
import {
  deviceSyncGrantRequestSchema,
  deviceSyncGrantResponseSchema,
  deviceSyncSocketQuerySchema,
  errorResponseSchema,
  NO_STORE,
} from "@ngriffin_uk/polychat-schemas";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { Hono } from "hono";

import { getDurableObjectStub } from "~/infrastructure/durable-objects/client";
import { addRoute } from "~/infrastructure/http/routeBuilder";
import { createDeviceSyncGrant, resolveDeviceSyncGrant } from "~/modules/sync/application/grant";
import type { IEnv, IUser } from "~/types";

const app = new Hono<{ Bindings: IEnv; Variables: { user?: IUser } }>();

const COORDINATOR_ORIGIN = "https://user-sync-coordinator";

function socketUrl(env: IEnv): string {
  const base = env.API_BASE_URL?.trim() || "https://api.polychat.app";

  return `${base.replace(/^http/, "ws")}/sync/ws`;
}

addRoute(app, "post", "/grant", {
  tags: ["sync"],
  summary: "Mint a short-lived device sync socket grant",
  auth: true,
  bodySchema: deviceSyncGrantRequestSchema,
  responses: {
    200: { description: "A device sync grant", schema: deviceSyncGrantResponseSchema },
    401: { description: "Not authenticated", schema: errorResponseSchema },
  },
  handler: async ({ body, raw, serviceContext, user }) => {
    raw.header("Cache-Control", NO_STORE);

    const grant = await createDeviceSyncGrant(serviceContext.env, {
      deviceId: body.deviceId,
      userId: user.id,
    });

    return { ...grant, socketUrl: socketUrl(serviceContext.env) };
  },
});

addRoute(app, "get", "/ws", {
  tags: ["sync"],
  summary: "Open the device sync socket",
  description: "Upgrades to a websocket. Authenticate with a grant from POST /sync/grant.",
  querySchema: deviceSyncSocketQuerySchema,
  responses: {
    101: { description: "Switched to a websocket" },
    400: { description: "Not a websocket upgrade", schema: errorResponseSchema },
  },
  handler: async ({ query, raw, serviceContext: { env } }) => {
    if (raw.req.header("Upgrade")?.toLowerCase() !== "websocket") {
      throw new AssistantError("Expected a websocket upgrade", ErrorType.PARAMS_ERROR, 400);
    }

    const { userId } = await resolveDeviceSyncGrant({
      env,
      grant: query.grant,
      deviceId: query.device_id,
    });
    const stub = getDurableObjectStub(env.USER_SYNC_COORDINATOR, String(userId));

    if (!stub) {
      throw new AssistantError("Device sync is not configured", ErrorType.CONFIGURATION_ERROR);
    }

    addInfraUsage("do_requests", 1);

    const url = new URL(`${COORDINATOR_ORIGIN}/connect`);

    url.searchParams.set("deviceId", query.device_id);
    url.searchParams.set("userId", String(userId));

    return stub.fetch(url.toString(), { headers: { Upgrade: "websocket" } });
  },
});

export default app;

import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { callDurableObject, getDurableObjectStub } from "~/infrastructure/durable-objects/client";
import type { IEnv } from "~/types";

const logger = getLogger({ prefix: "services/realtime/proxy-coordinator/client" });

export interface RealtimeProxyReservation {
  byok: boolean;
  release(): Promise<void>;
}

export async function reserveRealtimeProxySession({
  byok,
  env,
  expiresAt,
  jti,
  maxSessionSeconds,
  sessionId,
  userId,
}: {
  byok: boolean;
  env: IEnv;
  expiresAt: number;
  jti: string;
  maxSessionSeconds: number;
  sessionId: string;
  userId: number;
}): Promise<RealtimeProxyReservation> {
  const stub = getDurableObjectStub(env.REALTIME_PROXY_COORDINATOR, String(userId));

  if (!stub) {
    throw new AssistantError(
      "Realtime proxy coordinator is not configured",
      ErrorType.CONFIGURATION_ERROR,
    );
  }

  const result = await callDurableObject(() =>
    stub.reserveSession({
      expiresAt: expiresAt * 1000,
      jti,
      sessionExpiresAt: Date.now() + maxSessionSeconds * 1000,
      sessionId,
    }),
  );

  if (result.acquired === false) {
    const replayed = result.reason === "replayed";

    throw new AssistantError(
      replayed ? "Realtime proxy grant was already used" : "Realtime session limit reached",
      replayed ? ErrorType.AUTHENTICATION_ERROR : ErrorType.RATE_LIMIT_ERROR,
      replayed ? 401 : 429,
    );
  }

  let released = false;

  return {
    byok,
    async release(): Promise<void> {
      if (released) {
        return;
      }

      released = true;

      try {
        await callDurableObject(() => stub.releaseSession(jti));
      } catch (error) {
        logger.error("Realtime proxy reservation release failed", { error, userId });
      }
    },
  };
}

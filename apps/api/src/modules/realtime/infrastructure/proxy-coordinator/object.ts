import { Agent } from "agents";

import { MAX_REALTIME_PROXY_SESSIONS_PER_USER } from "~/config/realtime";
import type { IEnv } from "~/types";

interface StoredProxySession {
  expiresAt: number;
  sessionId: string;
}

export interface RealtimeProxyReservationRequest {
  expiresAt: number;
  jti: string;
  sessionExpiresAt: number;
  sessionId: string;
}

export type RealtimeProxyReservationResult =
  | { acquired: true }
  | { acquired: false; reason: "replayed" | "concurrency" };

export interface RealtimeProxyCoordinatorRpc {
  reserveSession(request: RealtimeProxyReservationRequest): Promise<RealtimeProxyReservationResult>;
  releaseSession(jti: string): Promise<void>;
}

const GRANT_PREFIX = "grant:";
const SESSION_PREFIX = "session:";

export class RealtimeProxyCoordinator extends Agent<IEnv> implements RealtimeProxyCoordinatorRpc {
  async reserveSession(
    request: RealtimeProxyReservationRequest,
  ): Promise<RealtimeProxyReservationResult> {
    const { storage } = this.ctx;
    const now = Date.now();
    const grants = await storage.list<number>({ prefix: GRANT_PREFIX });
    const sessions = await storage.list<StoredProxySession>({ prefix: SESSION_PREFIX });
    const grantKey = `${GRANT_PREFIX}${request.jti}`;

    if ((grants.get(grantKey) ?? 0) > now) {
      return { acquired: false, reason: "replayed" };
    }

    const expiredSessions = [...sessions].flatMap(([key, session]) =>
      session.expiresAt <= now ? [key] : [],
    );
    const expiredGrants = [...grants].flatMap(([key, expiresAt]) =>
      expiresAt <= now ? [key] : [],
    );

    for (const key of [...expiredSessions, ...expiredGrants]) {
      await storage.delete(key);
    }

    await storage.put(grantKey, request.expiresAt);

    if (sessions.size - expiredSessions.length >= MAX_REALTIME_PROXY_SESSIONS_PER_USER) {
      return { acquired: false, reason: "concurrency" };
    }

    await storage.put(`${SESSION_PREFIX}${request.jti}`, {
      expiresAt: request.sessionExpiresAt,
      sessionId: request.sessionId,
    } satisfies StoredProxySession);

    return { acquired: true };
  }

  async releaseSession(jti: string): Promise<void> {
    await this.ctx.storage.delete(`${SESSION_PREFIX}${jti}`);
  }
}

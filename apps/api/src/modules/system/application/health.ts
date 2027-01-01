import type { StatusResponse } from "@ngriffin_uk/polychat-schemas";

import type { IEnv } from "~/types";

import packageJson from "../../../../package.json";

export function readStatus(env: IEnv): StatusResponse {
  return {
    status: "ok",
    timestamp: new Date().toISOString(),
    version: packageJson.version,
    environment: env.ENV || "unknown",
  };
}

export async function readDetailedStatus(
  env: IEnv,
): Promise<{ healthy: boolean; response: StatusResponse }> {
  const startTime = Date.now();
  const healthChecks: Record<string, { status: string; responseTime?: number; error?: string }> =
    {};

  if (env.DB) {
    try {
      const dbStart = Date.now();

      await env.DB.prepare("SELECT 1").first();
      healthChecks.database = {
        status: "healthy",
        responseTime: Date.now() - dbStart,
      };
    } catch (error) {
      healthChecks.database = {
        status: "unhealthy",
        error: error instanceof Error ? error.message : "Unknown error",
      };
    }
  } else {
    healthChecks.database = {
      status: "not_configured",
    };
  }

  try {
    if (env.CACHE) {
      const cacheStart = Date.now();

      await env.CACHE.get("health-check");
      healthChecks.cache = {
        status: "healthy",
        responseTime: Date.now() - cacheStart,
      };
    } else {
      healthChecks.cache = {
        status: "not_configured",
      };
    }
  } catch (error) {
    healthChecks.cache = {
      status: "unhealthy",
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }

  if (env.FREE_RATE_LIMITER && env.PRO_RATE_LIMITER) {
    healthChecks.rateLimiter = {
      status: "configured",
    };
  } else {
    healthChecks.rateLimiter = {
      status: "not_configured",
    };
  }

  const totalResponseTime = Date.now() - startTime;
  const allHealthy = Object.values(healthChecks).every(
    (check) => check.status === "healthy" || check.status === "not_configured",
  );

  const response = {
    status: allHealthy ? "ok" : "degraded",
    timestamp: new Date().toISOString(),
    version: packageJson.version,
    responseTime: totalResponseTime,
    checks: healthChecks,
    environment: env.ENV || "unknown",
  };

  return { healthy: allHealthy, response };
}

import type { D1Database, ExecutionContext } from "@cloudflare/workers-types";
import type { UsageEmissionDelivery } from "@ngriffin_uk/polychat-ai-billing";
import {
  configuredComposioToolkits,
  warmOperationsCache,
} from "@ngriffin_uk/polychat-ai-integrations";
import type { OutboundGatewayFactory } from "@ngriffin_uk/polychat-ai-sandbox";
import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import type { LoggerOptions } from "@ngriffin_uk/polychat-ai-telemetry";
import {
  DEVICE_SYNC_DEVICE_ID_HEADER,
  deviceSyncDeviceIdSchema,
} from "@ngriffin_uk/polychat-schemas";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import {
  createRequestCache,
  type RequestCache,
} from "@ngriffin_uk/polychat-utility-server/request-cache";
import type { Context, MiddlewareHandler } from "hono";

import { requireCloudflareExecutionContext } from "~/infrastructure/cloudflare/execution-context";
import { loopbackOutboundGateway } from "~/infrastructure/cloudflare/outbound-gateway";
import { createRepositories, type Repositories } from "~/infrastructure/database/repositories";
import type { AnonymousUser, IEnv, IUser } from "~/types";

export interface ServiceContextOptions {
  env: IEnv;
  user?: IUser | null;
  anonymousUser?: AnonymousUser | null;
  requestId?: string;
  connectorRunId?: string;
  originDeviceId?: string | null;
  waitUntil?: (work: Promise<unknown>) => void;
  outboundGateway?: OutboundGatewayFactory;
  executionCtx?: ExecutionContext;
}

export interface RequestLocation {
  latitude?: number;
  longitude?: number;
}

export interface ServiceContext {
  env: IEnv;
  waitUntil: (work: Promise<unknown>) => void;
  outboundGateway?: OutboundGatewayFactory;
  executionCtx?: ExecutionContext;
  experimentAssignments: Record<string, string>;
  user?: IUser;
  anonymousUser?: AnonymousUser | null;
  requestId?: string;
  connectorRunId: string;
  connectorApprovalExecutionToken?: string;
  originDeviceId?: string | null;
  executionRunId?: string;
  executionActivityId?: string;
  executionRunAttempt?: number;
  executionRunUsageDelivery?: UsageEmissionDelivery;
  repositories: Repositories;
  requestCache: RequestCache;
  requireUser(): IUser;
  ensureDatabase(): D1Database;
  getLogger(options?: LoggerOptions): ReturnType<typeof getLogger>;
}

export function optionalRepositories(
  context: Pick<ServiceContext, "env" | "repositories">,
): Repositories | null {
  return context.env?.DB ? context.repositories : null;
}

export function withExecutionRunContext(
  context: ServiceContext,
  runId: string,
  runAttempt?: number,
  usageDelivery?: UsageEmissionDelivery,
): ServiceContext {
  return new Proxy(context, {
    get(target, property, receiver) {
      if (property === "executionRunId") {
        return runId;
      }

      if (property === "executionRunAttempt") {
        return runAttempt;
      }

      if (property === "executionRunUsageDelivery") {
        return usageDelivery;
      }

      return Reflect.get(target, property, receiver);
    },
  });
}

export function withRequestLocation(
  context: ServiceContext,
  location: RequestLocation | undefined,
): ServiceContext {
  if (!context.user || location?.latitude === undefined || location.longitude === undefined) {
    return context;
  }

  const user: IUser = {
    ...context.user,
    latitude: location.latitude,
    longitude: location.longitude,
  };

  return new Proxy(context, {
    get(target, property, receiver) {
      return property === "user" ? user : Reflect.get(target, property, receiver);
    },
  });
}

export function withExecutionActivityContext(
  context: ServiceContext,
  activityId: string,
): ServiceContext {
  return new Proxy(context, {
    get(target, property, receiver) {
      if (property === "executionActivityId") {
        return activityId;
      }

      return Reflect.get(target, property, receiver);
    },
  });
}

let operationsCacheWarmed = false;

export const createServiceContext = ({
  env,
  user,
  anonymousUser = null,
  requestId,
  connectorRunId = `connector_run_${generateId()}`,
  originDeviceId = null,
  waitUntil,
  outboundGateway,
  executionCtx,
}: ServiceContextOptions): ServiceContext => {
  const requestCache = createRequestCache();

  if (!operationsCacheWarmed && env.CACHE) {
    operationsCacheWarmed = true;
    const work = warmOperationsCache(env, Object.keys(configuredComposioToolkits));

    if (waitUntil) {
      waitUntil(work);
    } else {
      void work.catch(() => undefined);
    }
  }

  const ensureDatabase = (): D1Database => {
    if (!env.DB) {
      throw new AssistantError("Database not configured", ErrorType.CONFIGURATION_ERROR);
    }

    return env.DB;
  };

  const requireUser = (): IUser => {
    if (!user?.id) {
      throw new AssistantError("User is not authenticated", ErrorType.AUTHENTICATION_ERROR);
    }

    return user;
  };

  const getContextLogger = (options?: LoggerOptions) => {
    return getLogger({
      ...options,
      requestId,
    });
  };

  return {
    env,
    user: user ?? undefined,
    anonymousUser,
    requestId,
    connectorRunId,
    originDeviceId,
    requestCache,
    repositories: createRepositories(env),
    requireUser,
    ensureDatabase,
    waitUntil: waitUntil ?? ((work) => void work.catch(() => undefined)),
    outboundGateway,
    executionCtx,
    experimentAssignments: {},
    getLogger: getContextLogger,
  };
};

const SERVICE_CONTEXT_KEY = "serviceContext";

export interface ResolveServiceContextOptions {
  context?: ServiceContext;
  env?: IEnv;
  user?: IUser | null;
  anonymousUser?: AnonymousUser | null;
  requestId?: string;
  waitUntil?: (work: Promise<unknown>) => void;
}

export const resolveServiceContext = ({
  context,
  env,
  user,
  anonymousUser = null,
  requestId,
  waitUntil,
}: ResolveServiceContextOptions): ServiceContext => {
  if (context) {
    return context;
  }

  if (!env) {
    throw new AssistantError("Service context requires environment", ErrorType.CONFIGURATION_ERROR);
  }

  return createServiceContext({
    env,
    user,
    anonymousUser,
    requestId,
    waitUntil,
  });
};

function hostExecutionContext(c: Context): unknown {
  try {
    return c.executionCtx;
  } catch {
    return undefined;
  }
}

function cloudflareExecutionContext(c: Context): ExecutionContext | undefined {
  try {
    return requireCloudflareExecutionContext(hostExecutionContext(c));
  } catch {
    return undefined;
  }
}

function readOriginDeviceId(c: Context): string | null {
  const parsed = deviceSyncDeviceIdSchema.safeParse(c.req.header(DEVICE_SYNC_DEVICE_ID_HEADER));

  return parsed.success ? parsed.data : null;
}

export const serviceContextMiddleware: MiddlewareHandler = async (c, next) => {
  const existing = c.get(SERVICE_CONTEXT_KEY);

  if (!existing) {
    const user = c.get("user") as IUser | null | undefined;
    const anonymousUser = c.get("anonymousUser") as AnonymousUser | undefined;
    const requestId = c.get("requestId") as string | undefined;
    const context = createServiceContext({
      env: c.env as IEnv,
      user,
      anonymousUser: anonymousUser ?? null,
      requestId,
      originDeviceId: readOriginDeviceId(c),
      waitUntil: (work) => c.executionCtx?.waitUntil(work),
      outboundGateway: loopbackOutboundGateway(() => hostExecutionContext(c)),
      executionCtx: cloudflareExecutionContext(c),
    });

    c.set(SERVICE_CONTEXT_KEY, context);
  }

  await next();
};

export const getServiceContext = (c: Context): ServiceContext => {
  const existing = c.get(SERVICE_CONTEXT_KEY) as ServiceContext | undefined;

  if (existing) {
    return existing;
  }

  const user = c.get("user") as IUser | null | undefined;
  const anonymousUser = c.get("anonymousUser") as AnonymousUser | undefined;
  const requestId = c.get("requestId") as string | undefined;
  const context = createServiceContext({
    env: c.env as IEnv,
    user,
    anonymousUser: anonymousUser ?? null,
    requestId,
    originDeviceId: readOriginDeviceId(c),
    waitUntil: (work) => c.executionCtx?.waitUntil(work),
    outboundGateway: loopbackOutboundGateway(() => hostExecutionContext(c)),
    executionCtx: cloudflareExecutionContext(c),
  });

  c.set(SERVICE_CONTEXT_KEY, context);

  return context;
};

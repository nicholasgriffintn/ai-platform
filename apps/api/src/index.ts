import { setComposioDeprecationHandler } from "@ngriffin_uk/polychat-ai-integrations";
import { OutboundGateway as OutboundGatewayEntrypoint } from "@ngriffin_uk/polychat-ai-sandbox/worker";
import {
  LogLevel,
  getLogger,
  onLogRecord,
  parseLogLevel,
} from "@ngriffin_uk/polychat-ai-telemetry";
import {
  ACCOUNT_EXPORT_NEXT_HEADER,
  DEVICE_SYNC_DEVICE_ID_HEADER,
} from "@ngriffin_uk/polychat-schemas";
import {
  instrumentAgentWithSentry,
  instrumentDurableObjectWithSentry,
  instrumentWorkflowWithSentry,
  withSentry,
} from "@sentry/cloudflare";
import { type Context, Hono } from "hono";
import { cors } from "hono/cors";
import { csrf } from "hono/csrf";
import { HTTPException } from "hono/http-exception";

import { handleAIServiceError, normaliseApiError } from "~/infrastructure/errors";

import { registerApiRoutes } from "./app";
import { assertValidEnv } from "./config/env";
import { serviceContextMiddleware } from "./infrastructure/context/serviceContext";
import { withRequestDatabase } from "./infrastructure/database/request-session";
import { isCsrfExempt } from "./infrastructure/http/csrf";
import { isAllowedOrigin } from "./infrastructure/http/origins";
import { captureApiError, captureLoggedError, getSentryOptions } from "./infrastructure/sentry";
import { authMiddleware } from "./middleware/auth";
import { infraMeteringMiddleware } from "./middleware/infraMetering";
import { ipRateLimit } from "./middleware/ipRateLimit";
import { loggerMiddleware } from "./middleware/loggerMiddleware";
import { rateLimit } from "./middleware/rateLimit";
import { securityHeaders } from "./middleware/securityHeaders";
import { serverTimingMiddleware } from "./middleware/serverTiming";
import { receiveChannelEmail } from "./modules/channels/application/email-intake";
import { ConversationCoordinator as ConversationCoordinatorObject } from "./modules/conversations/infrastructure/coordinator/object";
import { MachineRunCoordinator as MachineRunCoordinatorObject } from "./modules/machines/infrastructure/run-coordinator";
import { recoverInterruptedLocalRuns } from "./modules/queue/application/local-recovery";
import { RealtimeProxyCoordinator as RealtimeProxyCoordinatorObject } from "./modules/realtime/infrastructure/proxy-coordinator/object";
import { SandboxRunCoordinator as SandboxRunCoordinatorObject } from "./modules/sandbox/infrastructure/run-coordinator/object";
import { SiteRuntime as SiteRuntimeObject } from "./modules/sites/infrastructure/runtime";
import "./models";
import "./tools";
import { UserSyncCoordinator as UserSyncCoordinatorObject } from "./modules/sync/infrastructure/coordinator/object";
import { registerSystemRoutes } from "./modules/system/api/routes";
import type { IEnv } from "./types";
import { consumeUsageBatch, TaskWorkflow as TaskWorkflowEntrypoint, workflows } from "./workflows";

onLogRecord(captureLoggedError);

const composioDeprecationLogger = getLogger({ prefix: "apps/api/composio-deprecations" });

setComposioDeprecationHandler((deprecations) => {
  for (const deprecation of deprecations) {
    composioDeprecationLogger.warn("Composio toolkit version is deprecated", {
      slug: deprecation.slug,
      version: deprecation.version,
      sunsetDate: deprecation.sunsetDate,
    });
  }
});

const app = new Hono<{
  Bindings: IEnv;
}>();

const corsOrigin = (origin: string, c: Context) =>
  origin && isAllowedOrigin(origin, c.env.ENV, c.env.APP_BASE_URL) ? origin : "";

const csrfOrigin = (origin: string, c: Context) =>
  origin !== "" && isAllowedOrigin(origin, c.env.ENV, c.env.APP_BASE_URL);

const csrfMiddleware = csrf({
  origin: csrfOrigin,
});

app.use(
  "*",
  cors({
    origin: corsOrigin,
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: [
      "Content-Type",
      "Authorization",
      "X-CSRF-Token",
      "x-captcha-token",
      "X-Notification-Installation",
      "X-Platform",
      DEVICE_SYNC_DEVICE_ID_HEADER,
      "sentry-trace",
      "baggage",
    ],
    exposeHeaders: [ACCOUNT_EXPORT_NEXT_HEADER],
    credentials: true,
    maxAge: 86400,
  }),
);

app.use("*", (c, next) => {
  if (isCsrfExempt({ path: c.req.path, authorization: c.req.header("Authorization") })) {
    return next();
  }

  return csrfMiddleware(c, next);
});

app.use(securityHeaders());

app.use("*", loggerMiddleware);

app.use("*", serverTimingMiddleware);

app.use("*", infraMeteringMiddleware);

app.use("/status", async (_c, next) => next());
app.use("/openapi", async (_c, next) => next());

app.use("*", ipRateLimit);

app.use("*", authMiddleware);

app.use("*", rateLimit);

app.use("*", serviceContextMiddleware);

registerSystemRoutes(app);
registerApiRoutes(app);

app.notFound((c) => c.json({ status: "not found" }, 404));

app.onError((err, _c) => {
  if (err instanceof HTTPException) {
    return err.getResponse();
  }

  const error = normaliseApiError(err);

  captureApiError(error, err);

  return handleAIServiceError(error);
});

let hasLoggedStart = false;

const handler = {
  async fetch(request: Request, env: IEnv, ctx: ExecutionContext) {
    assertValidEnv(env);

    const logLevel = parseLogLevel(env.LOG_LEVEL) ?? LogLevel.INFO;

    const logger = getLogger({ prefix: "api", level: logLevel });

    if (!hasLoggedStart) {
      logger.info(`Application starting (log level=${LogLevel[logLevel]})`);
      hasLoggedStart = true;
    }

    if (env.ENV === "development") {
      ctx.waitUntil(recoverInterruptedLocalRuns(env));
    }

    return app.fetch(request, withRequestDatabase(env), ctx);
  },
  async email(message: ForwardableEmailMessage, env: IEnv): Promise<void> {
    assertValidEnv(env);
    await receiveChannelEmail(withRequestDatabase(env), message);
  },
  async scheduled(event: ScheduledController, env: IEnv): Promise<void> {
    assertValidEnv(env);
    await workflows.runCron(env, event);
  },
  async queue(batch: MessageBatch, env: IEnv): Promise<void> {
    assertValidEnv(env);
    await consumeUsageBatch(env, batch.messages);
  },
} satisfies ExportedHandler<IEnv>;

export default withSentry(getSentryOptions, handler);

const getDurableObjectSentryOptions = (env: IEnv) => getSentryOptions(env);

export const ConversationCoordinator = instrumentAgentWithSentry(
  getDurableObjectSentryOptions,
  ConversationCoordinatorObject,
);
export const MachineRunCoordinator = instrumentAgentWithSentry(
  getDurableObjectSentryOptions,
  MachineRunCoordinatorObject,
);
export const RealtimeProxyCoordinator = instrumentAgentWithSentry(
  getDurableObjectSentryOptions,
  RealtimeProxyCoordinatorObject,
);
export const SandboxRunCoordinator = instrumentAgentWithSentry(
  getDurableObjectSentryOptions,
  SandboxRunCoordinatorObject,
);
export const UserSyncCoordinator = instrumentAgentWithSentry(
  getDurableObjectSentryOptions,
  UserSyncCoordinatorObject,
);

export const SiteRuntime = instrumentDurableObjectWithSentry(
  getDurableObjectSentryOptions,
  SiteRuntimeObject,
);

export const TaskWorkflow = instrumentWorkflowWithSentry(
  getDurableObjectSentryOptions,
  TaskWorkflowEntrypoint,
);

export const OutboundGateway = withSentry(getSentryOptions, OutboundGatewayEntrypoint);

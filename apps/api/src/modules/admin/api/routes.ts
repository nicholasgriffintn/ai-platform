import {
  adminTaskDetailSchema,
  adminTaskParamsSchema,
  adminTasksQuerySchema,
  adminTasksResponseSchema,
} from "@ngriffin_uk/polychat-schemas";
import { Hono } from "hono";

import { defineResource } from "~/infrastructure/http/resource";
import { addRoute } from "~/infrastructure/http/routeBuilder";
import { requireStrictAdmin } from "~/middleware/adminMiddleware";
import { createRouteLogger } from "~/middleware/loggerMiddleware";
import {
  cancelAdminTask,
  listAdminTasks,
  readAdminTask,
  retryAdminTask,
} from "~/modules/admin/application/tasks";
import type { IEnv } from "~/types";

const app = new Hono<{ Bindings: IEnv }>();
const logger = createRouteLogger("admin");

app.use("/*", async (ctx, next) => {
  logger.info(`Processing admin route: ${ctx.req.method} ${ctx.req.path}`);

  return next();
});

addRoute(app, "get", "/tasks", {
  tags: ["admin"],
  summary: "See background tasks across every account",
  description:
    "Summarises the last day of work by task type, and lists the most recently updated tasks for the chosen view and type.",
  querySchema: adminTasksQuerySchema,
  auth: true,
  middleware: [requireStrictAdmin],
  responses: {
    "200": { description: "Background tasks", schema: adminTasksResponseSchema },
  },
  handler: async ({ query, serviceContext }) => listAdminTasks(serviceContext, query),
});

defineResource(app, { path: "/tasks", idParam: "task_id", tags: ["admin"] }, (tasks) => {
  tasks
    .read({
      auth: true,
      middleware: [requireStrictAdmin],
      summary: "Read a background task, its workflow run and its steps",
      paramSchema: adminTaskParamsSchema,
      responses: { 200: { description: "Task detail", schema: adminTaskDetailSchema } },
      handler: ({ params, serviceContext }) => readAdminTask(serviceContext, params.task_id),
    })
    .action("retry", {
      auth: true,
      middleware: [requireStrictAdmin],
      summary: "Start a fresh run for a failed or cancelled task",
      paramSchema: adminTaskParamsSchema,
      responses: { 200: { description: "Task detail", schema: adminTaskDetailSchema } },
      handler: ({ params, serviceContext }) => retryAdminTask(serviceContext, params.task_id),
    })
    .action("cancel", {
      auth: true,
      middleware: [requireStrictAdmin],
      summary: "Cancel a task and stop its workflow run",
      paramSchema: adminTaskParamsSchema,
      responses: { 200: { description: "Task detail", schema: adminTaskDetailSchema } },
      handler: ({ params, serviceContext }) => cancelAdminTask(serviceContext, params.task_id),
    });
});

export default app;

import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { and, count, eq, gt, isNull, or, sql } from "drizzle-orm";

import { createDatabaseClient } from "~/infrastructure/database/client";
import {
  resource,
  resourceRevision,
  scopedConfiguration,
  user,
} from "~/infrastructure/database/schema";
import { TaskService } from "~/modules/queue/application/TaskService";
import { TaskRepository } from "~/modules/queue/infrastructure/TaskRepository";
import type { IEnv } from "~/types";

const logger = getLogger({ prefix: "modules/memory/schedule" });

const MIN_NEW_MEMORIES_FOR_SYNTHESIS = 5;

export async function scheduleDailySynthesis(env: IEnv): Promise<void> {
  try {
    const database = createDatabaseClient(env.DB);
    const latestSynthesis = database
      .select({
        user_id: resource.created_by_user_id,
        created_at: sql<string>`MAX(${resource.created_at})`.as("latest_synthesis_at"),
      })
      .from(resource)
      .where(
        and(
          eq(resource.resource_type, "synthesis"),
          eq(resource.namespace, "global"),
          eq(resource.is_active, true),
        ),
      )
      .groupBy(resource.created_by_user_id)
      .as("latest_synthesis");
    const users = await database
      .select({ id: user.id, new_memory_count: count(resourceRevision.id) })
      .from(user)
      .innerJoin(
        scopedConfiguration,
        and(eq(scopedConfiguration.user_id, user.id), eq(scopedConfiguration.kind, "preferences")),
      )
      .leftJoin(latestSynthesis, eq(latestSynthesis.user_id, user.id))
      .leftJoin(
        resource,
        and(
          eq(resource.resource_type, "memory"),
          eq(resource.kind, "memory"),
          eq(resource.scope_type, "personal"),
          eq(resource.scope_id, sql`CAST(${user.id} AS TEXT)`),
          isNull(resource.deleted_at),
        ),
      )
      .leftJoin(
        resourceRevision,
        and(
          eq(resourceRevision.resource_type, "memory"),
          eq(resourceRevision.document_id, resource.id),
          or(
            isNull(latestSynthesis.created_at),
            gt(resourceRevision.created_at, latestSynthesis.created_at),
          ),
        ),
      )
      .where(sql`json_extract(${scopedConfiguration.payload}, '$.memories_save_enabled') = 1`)
      .groupBy(user.id);

    if (users.length === 0) {
      logger.info("No users with memories enabled for daily synthesis");

      return;
    }

    const taskService = new TaskService(env, new TaskRepository(env));
    let scheduledCount = 0;

    for (const { id, new_memory_count: newMemoryCount } of users) {
      if (newMemoryCount < MIN_NEW_MEMORIES_FOR_SYNTHESIS) {
        continue;
      }

      try {
        await taskService.enqueueTask({
          task_type: "memory_synthesis",
          user_id: id,
          task_data: {},
          priority: 5,
        });

        scheduledCount++;
      } catch (error) {
        logger.error(`Failed to schedule synthesis for user ${id}:`, error);
      }
    }

    logger.info(
      `Scheduled daily synthesis for ${scheduledCount} users (out of ${users.length} total)`,
    );
  } catch (error) {
    logger.error("Failed to schedule daily synthesis:", error);
    throw error;
  }
}

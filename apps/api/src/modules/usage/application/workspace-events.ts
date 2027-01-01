import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { and, eq, inArray } from "drizzle-orm";

import { createDatabaseClient } from "~/infrastructure/database/client";
import { resourceGrant } from "~/infrastructure/database/schema";
import { requiredColumn } from "~/infrastructure/database/sql";
import {
  publishSyncEvents,
  syncTopic,
  type SyncPublisher,
} from "~/modules/sync/application/publish";

export async function publishWorkspaceUsageChanged(
  publisher: SyncPublisher,
  workspaceId: string,
  period: string,
): Promise<void> {
  if (!publisher.env?.DB || !publisher.env.USER_SYNC_COORDINATOR) {
    return;
  }

  try {
    const managers = await createDatabaseClient(publisher.env.DB)
      .select({ userId: requiredColumn(resourceGrant.user_id) })
      .from(resourceGrant)
      .where(
        and(
          eq(resourceGrant.kind, "membership"),
          eq(resourceGrant.workspace_id, workspaceId),
          inArray(resourceGrant.role, ["owner", "admin"]),
        ),
      );

    await publishSyncEvents(
      publisher.env,
      managers.map(({ userId }) => ({
        audience: [userId],
        topic: syncTopic("user", userId),
        type: "workspace_usage.changed",
        data: { workspaceId, period },
      })),
    );
  } catch (error) {
    getLogger({ prefix: "usage/workspace-events" }).error("Workspace usage notification failed", {
      error,
      workspaceId,
    });
  }
}

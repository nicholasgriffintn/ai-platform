import { and, type Column, eq, exists, inArray, or, type SQL, sql } from "drizzle-orm";

import type { DatabaseClient } from "~/infrastructure/database/client";
import { channelBinding, project, resourceGrant } from "~/infrastructure/database/schema";

interface ChannelAccessOptions {
  personalGuard?: SQL;
  roleGuard?: SQL;
}

export function channelAccess(
  database: DatabaseClient,
  user: number | Column,
  { personalGuard, roleGuard }: ChannelAccessOptions = {},
): SQL | undefined {
  return or(
    and(
      eq(channelBinding.scope_type, "personal"),
      eq(channelBinding.scope_id, sql`CAST(CAST(${user} AS INTEGER) AS TEXT)`),
      personalGuard,
    ),
    and(
      eq(channelBinding.scope_type, "project"),
      exists(
        database
          .select({ found: sql`1` })
          .from(project)
          .innerJoin(
            resourceGrant,
            and(
              eq(resourceGrant.kind, "membership"),
              eq(resourceGrant.workspace_id, project.workspace_id),
            ),
          )
          .where(
            and(
              eq(project.id, channelBinding.scope_id),
              sql`${resourceGrant.user_id} = ${user}`,
              roleGuard,
            ),
          ),
      ),
    ),
  );
}

export function channelAdminAccess(database: DatabaseClient, user: number): SQL | undefined {
  return channelAccess(database, user, {
    roleGuard: inArray(resourceGrant.role, ["owner", "admin"]),
  });
}

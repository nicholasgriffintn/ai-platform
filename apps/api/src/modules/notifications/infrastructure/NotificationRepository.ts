import { safeParseJson } from "@ngriffin_uk/polychat-utility-core";
import { sha256Hex } from "@ngriffin_uk/polychat-utility-server/crypto";
import { and, eq, getTableColumns, inArray, isNull, sql, desc } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { activityRecord } from "~/infrastructure/database/schema";
import { requiredColumn, typedColumn } from "~/infrastructure/database/sql";
import {
  ActivityRepository,
  type ActivityRecord,
} from "~/modules/activity/infrastructure/ActivityRepository";
import {
  inboxNotificationSchema,
  type InboxNotification,
} from "~/modules/notifications/domain/inbox";

const activityColumns = {
  ...getTableColumns(activityRecord),
  updated_at: requiredColumn(activityRecord.updated_at),
  data: typedColumn<ActivityRecord["data"]>(activityRecord.data),
};

export class NotificationRepository extends BaseRepository {
  async create(
    userId: number,
    eventKey: string,
    input: Omit<InboxNotification, "readAt" | "dismissedAt" | "dispatchedAt">,
  ): Promise<string> {
    const data = inboxNotificationSchema.parse(input);
    const id = `notification:${await sha256Hex(`${userId}:${data.source}:${eventKey}`)}`;

    await new ActivityRepository(this.env).recordActivityOnce({
      id,
      createdByUserId: userId,
      conversationId: null,
      capabilityId: "notifications",
      groupId: data.source,
      kind: "notification",
      status: "queued",
      summary: data.title,
      data,
      createdAt: new Date().toISOString(),
    });

    return id;
  }

  async get(userId: number, id: string) {
    const row = await this.database
      .select(activityColumns)
      .from(activityRecord)
      .where(
        and(
          eq(activityRecord.id, id),
          eq(activityRecord.created_by_user_id, userId),
          isNull(activityRecord.project_id),
          eq(activityRecord.capability_id, "notifications"),
          eq(activityRecord.kind, "notification"),
        ),
      )
      .get();
    const parsed = inboxNotificationSchema.safeParse(safeParseJson(row?.data ?? "null"));

    return row && parsed.success
      ? { ...parsed.data, id: row.id, createdAt: row.created_at, status: row.status }
      : null;
  }

  async list(userId: number, options: { source?: string; pending?: boolean } = {}) {
    const rows = await this.database
      .select(activityColumns)
      .from(activityRecord)
      .where(
        and(
          eq(activityRecord.created_by_user_id, userId),
          isNull(activityRecord.project_id),
          eq(activityRecord.capability_id, "notifications"),
          eq(activityRecord.kind, "notification"),
          inArray(activityRecord.status, ["queued", "succeeded"]),
          sql`json_extract(${activityRecord.data}, '$.expiresAt') > ${new Date().toISOString()}`,
          sql`json_extract(${activityRecord.data}, '$.dismissedAt') IS NULL`,
          options.source ? eq(activityRecord.group_id, options.source) : undefined,
          options.pending
            ? sql`json_extract(${activityRecord.data}, '$.dispatchedAt') IS NULL`
            : eq(activityRecord.status, "succeeded"),
        ),
      )
      .orderBy(desc(activityRecord.created_at))
      .limit(100);

    return rows.flatMap((row) => {
      const parsed = inboxNotificationSchema.safeParse(safeParseJson(row.data));

      return parsed.success ? [{ ...parsed.data, id: row.id, createdAt: row.created_at }] : [];
    });
  }

  async update(
    userId: number,
    id: string,
    input: {
      status?: "succeeded" | "cancelled";
      payload?: Record<string, unknown>;
      dispatchedAt?: string;
    },
  ) {
    await this.database
      .update(activityRecord)
      .set({
        status: sql`COALESCE(${input.status ?? null}, ${activityRecord.status})`,
        data: sql`json_patch(${activityRecord.data}, json(${JSON.stringify({
          ...(input.payload ? { payload: input.payload } : {}),
          ...(input.dispatchedAt ? { dispatchedAt: input.dispatchedAt } : {}),
        })}))`,
        updated_at: new Date().toISOString(),
      })
      .where(
        and(
          eq(activityRecord.id, id),
          eq(activityRecord.created_by_user_id, userId),
          isNull(activityRecord.project_id),
          eq(activityRecord.capability_id, "notifications"),
          eq(activityRecord.kind, "notification"),
          inArray(activityRecord.status, ["queued", "succeeded"]),
        ),
      );
  }

  async cancelSource(userId: number, source: string): Promise<void> {
    await this.database
      .update(activityRecord)
      .set({ status: "cancelled", updated_at: new Date().toISOString() })
      .where(
        and(
          eq(activityRecord.created_by_user_id, userId),
          isNull(activityRecord.project_id),
          eq(activityRecord.capability_id, "notifications"),
          eq(activityRecord.kind, "notification"),
          eq(activityRecord.group_id, source),
          inArray(activityRecord.status, ["queued", "succeeded"]),
        ),
      );
  }

  async updateReceipts(
    userId: number,
    ids: readonly string[],
    action: "read" | "dismiss",
  ): Promise<number> {
    const notificationIds = [...new Set(ids.filter((id) => id.startsWith("notification:")))];

    if (notificationIds.length === 0) {
      return 0;
    }

    const now = new Date().toISOString();
    const result = await this.database
      .update(activityRecord)
      .set({
        data: sql`json_set(${activityRecord.data}, ${action === "read" ? "$.readAt" : "$.dismissedAt"}, ${now})`,
        updated_at: now,
      })
      .where(
        and(
          inArray(
            activityRecord.id,
            sql`(SELECT value FROM json_each(${JSON.stringify(notificationIds)}))`,
          ),
          eq(activityRecord.created_by_user_id, userId),
          isNull(activityRecord.project_id),
          eq(activityRecord.capability_id, "notifications"),
          eq(activityRecord.kind, "notification"),
          eq(activityRecord.status, "succeeded"),
        ),
      );

    return result.meta.changes ?? 0;
  }
}

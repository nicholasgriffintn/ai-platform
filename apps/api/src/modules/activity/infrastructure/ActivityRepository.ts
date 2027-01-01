import { SANDBOX_RUNS_CAPABILITY_ID } from "@ngriffin_uk/polychat-schemas";
import { generateId, hasDefinedValue } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  gte,
  inArray,
  or,
  sql,
  isNull,
  type SQL,
} from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { activityRecord } from "~/infrastructure/database/schema";
import { requiredColumn, typedColumn, precedes } from "~/infrastructure/database/sql";
import { publishProjectEvent } from "~/modules/sync/application/conversation-events";

const activityColumns = {
  ...getTableColumns(activityRecord),
  updated_at: requiredColumn(activityRecord.updated_at),
  data: typedColumn<ActivityRecord["data"]>(activityRecord.data),
};

export type ActivityStatus =
  | "queued"
  | "running"
  | "waiting"
  | "succeeded"
  | "failed"
  | "cancelled";

export interface ActivityRecord {
  id: string;
  created_by_user_id: number;
  project_id: string | null;
  conversation_id: string | null;
  capability_id: string;
  group_id: string | null;
  kind: string;
  status: ActivityStatus;
  summary: string;
  data: string;
  created_at: string;
  updated_at: string;
}

interface ActivityListOptions {
  kind?: string;
  conversationId?: string;
  capabilityId?: string;
  status?: ActivityStatus;
  limit: number;
  after?: string;
}

export class ActivityRepository extends BaseRepository {
  private announce(record: ActivityRecord | null): void {
    if (record?.capability_id === SANDBOX_RUNS_CAPABILITY_ID && record.project_id) {
      void publishProjectEvent({ env: this.env }, record.project_id, "workbench_run.changed", {
        conversationId: record.conversation_id,
        activityId: record.id,
        status: record.status,
      });
    }
  }

  private async announceGroup(capabilityId: string, groupId: string): Promise<void> {
    if (capabilityId !== SANDBOX_RUNS_CAPABILITY_ID) {
      return;
    }

    const records = await this.database
      .select(activityColumns)
      .from(activityRecord)
      .where(
        and(eq(activityRecord.capability_id, capabilityId), eq(activityRecord.group_id, groupId)),
      );

    for (const record of records) {
      this.announce(record);
    }
  }

  async createActivity(input: {
    createdByUserId: number;
    projectId?: string | null;
    conversationId?: string | null;
    capabilityId: string;
    groupId?: string | null;
    kind: string;
    status: ActivityStatus;
    summary: string;
    data?: Record<string, unknown>;
  }): Promise<ActivityRecord> {
    const activity = await this.database
      .insert(activityRecord)
      .values({
        id: generateId(),
        created_by_user_id: input.createdByUserId,
        project_id: input.projectId ?? null,
        conversation_id: input.conversationId ?? null,
        capability_id: input.capabilityId,
        group_id: input.groupId ?? null,
        kind: input.kind,
        status: input.status,
        summary: input.summary,
        data: input.data ?? {},
      })
      .returning(activityColumns)
      .get();

    if (!activity) {
      throw new AssistantError("Failed to create activity", ErrorType.DATABASE_ERROR);
    }

    this.announce(activity);

    return activity;
  }

  async recordActivityOnce(input: {
    id: string;
    createdByUserId: number;
    conversationId: string | null;
    capabilityId: string;
    groupId: string;
    kind: string;
    status: ActivityStatus;
    summary: string;
    data: Record<string, unknown>;
    createdAt: string;
  }): Promise<ActivityRecord> {
    await this.database
      .insert(activityRecord)
      .values({
        id: input.id,
        created_by_user_id: input.createdByUserId,
        project_id: null,
        conversation_id: input.conversationId,
        capability_id: input.capabilityId,
        group_id: input.groupId,
        kind: input.kind,
        status: input.status,
        summary: input.summary,
        data: input.data,
        created_at: input.createdAt,
        updated_at: input.createdAt,
      })
      .onConflictDoNothing();

    const record = await this.getActivityById(input.id);

    if (!record) {
      throw new AssistantError("Failed to record activity", ErrorType.DATABASE_ERROR);
    }

    return record;
  }

  async listConversationActivitiesSince(params: {
    conversationId: string;
    capabilityId: string;
    since: string;
    limit: number;
  }): Promise<ActivityRecord[]> {
    return this.database
      .select(activityColumns)
      .from(activityRecord)
      .where(
        and(
          eq(activityRecord.conversation_id, params.conversationId),
          eq(activityRecord.capability_id, params.capabilityId),
          gte(activityRecord.created_at, params.since),
        ),
      )
      .orderBy(desc(activityRecord.created_at))
      .limit(params.limit);
  }

  async getActivityById(activityId: string): Promise<ActivityRecord | null> {
    return (
      (await this.database
        .select(activityColumns)
        .from(activityRecord)
        .where(eq(activityRecord.id, activityId))
        .get()) ?? null
    );
  }

  async getActivityByGroup(capabilityId: string, groupId: string): Promise<ActivityRecord | null> {
    return (
      (await this.database
        .select(activityColumns)
        .from(activityRecord)
        .where(
          and(eq(activityRecord.capability_id, capabilityId), eq(activityRecord.group_id, groupId)),
        )
        .get()) ?? null
    );
  }

  async listRecentUserActivities(userId: number, capabilityId: string): Promise<ActivityRecord[]> {
    return this.database
      .select(activityColumns)
      .from(activityRecord)
      .where(
        and(
          eq(activityRecord.created_by_user_id, userId),
          eq(activityRecord.capability_id, capabilityId),
          or(
            inArray(activityRecord.status, ["queued", "running", "waiting"]),
            gte(activityRecord.created_at, sql`datetime('now', '-1 day')`),
          ),
        ),
      )
      .orderBy(desc(activityRecord.created_at));
  }

  async listPersonalActivities(
    userId: number,
    options: ActivityListOptions,
  ): Promise<ActivityRecord[]> {
    return this.listActivities(
      [eq(activityRecord.created_by_user_id, userId), isNull(activityRecord.project_id)],
      options,
    );
  }

  async listProjectActivities(
    projectId: string,
    options: ActivityListOptions,
  ): Promise<ActivityRecord[]> {
    return this.listActivities([eq(activityRecord.project_id, projectId)], options);
  }

  private async listActivities(
    scope: SQL[],
    options: ActivityListOptions,
  ): Promise<ActivityRecord[]> {
    return this.database
      .select(activityColumns)
      .from(activityRecord)
      .where(
        and(
          ...scope,
          options.conversationId === undefined
            ? undefined
            : eq(activityRecord.conversation_id, options.conversationId),
          options.capabilityId === undefined
            ? undefined
            : eq(activityRecord.capability_id, options.capabilityId),
          options.status === undefined ? undefined : eq(activityRecord.status, options.status),
          options.kind === undefined ? undefined : eq(activityRecord.kind, options.kind),
          options.after
            ? precedes(
                [activityRecord.created_at, activityRecord.id],
                this.database
                  .select({ created_at: activityRecord.created_at, id: activityRecord.id })
                  .from(activityRecord)
                  .where(eq(activityRecord.id, options.after)),
              )
            : undefined,
        ),
      )
      .orderBy(desc(activityRecord.created_at), desc(activityRecord.id))
      .limit(options.limit);
  }

  async updateActivity(
    activityId: string,
    updates: { status?: ActivityStatus; summary?: string; data?: Record<string, unknown> },
  ): Promise<ActivityRecord | null> {
    if (hasDefinedValue(updates)) {
      await this.database
        .update(activityRecord)
        .set(updates)
        .where(eq(activityRecord.id, activityId));
    }

    const record = await this.getActivityById(activityId);

    this.announce(record);

    return record;
  }

  async listActiveActivitiesUpdatedBefore(
    capabilityId: string,
    updatedBefore: string,
    limit: number,
  ): Promise<ActivityRecord[]> {
    return this.database
      .select(activityColumns)
      .from(activityRecord)
      .where(
        and(
          eq(activityRecord.capability_id, capabilityId),
          inArray(activityRecord.status, ["queued", "running"]),
          sql`datetime(${activityRecord.updated_at}) < datetime(${updatedBefore})`,
        ),
      )
      .orderBy(asc(activityRecord.updated_at))
      .limit(limit);
  }

  async cancelActiveActivitiesByGroup(capabilityId: string, groupId: string): Promise<void> {
    await this.database
      .update(activityRecord)
      .set({ status: "cancelled" })
      .where(
        and(
          eq(activityRecord.capability_id, capabilityId),
          eq(activityRecord.group_id, groupId),
          inArray(activityRecord.status, ["queued", "running", "waiting"]),
        ),
      );
    await this.announceGroup(capabilityId, groupId);
  }

  async failActiveActivitiesByGroup(
    capabilityId: string,
    groupId: string,
    summary: string,
  ): Promise<void> {
    await this.database
      .update(activityRecord)
      .set({ status: "failed", summary: summary.slice(0, 200) })
      .where(
        and(
          eq(activityRecord.capability_id, capabilityId),
          eq(activityRecord.group_id, groupId),
          inArray(activityRecord.status, ["queued", "running"]),
        ),
      );
    await this.announceGroup(capabilityId, groupId);
  }
}

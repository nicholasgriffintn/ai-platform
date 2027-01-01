import {
  createTaskInboxItemId,
  parseTaskInboxItemId,
  type RegisterTaskNotification,
  type ProjectTaskBlockedReason,
  type ProjectTaskStatus,
  type TaskNotificationCategory,
  type TaskNotificationPreferences,
  type TaskNotificationRegistration,
} from "@ngriffin_uk/polychat-schemas";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import {
  decryptJsonPayload,
  encryptJsonPayload,
  isEncryptedJsonPayload,
  sha256Hex,
} from "@ngriffin_uk/polychat-utility-server/crypto";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";
import {
  and,
  asc,
  desc,
  eq,
  exists,
  getTableColumns,
  isNull,
  or,
  sql,
  type SQL,
  inArray,
  ne,
} from "drizzle-orm";
import z from "zod/v4";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import {
  type TaskNotificationDeliveryRow,
  delivery,
  notificationEndpoint,
  projectTask,
  resourceGrant,
  user,
  project,
  userResourceState,
} from "~/infrastructure/database/schema";
import {
  currentTimestamp,
  excluded,
  keepValue,
  requiredColumn,
  typedColumn,
} from "~/infrastructure/database/sql";
import type { IEnv } from "~/types";

const registrationColumns = {
  ...getTableColumns(notificationEndpoint),
  installation_id: requiredColumn(notificationEndpoint.installation_id),
  endpoint_hash: requiredColumn(notificationEndpoint.endpoint_hash),
  state: requiredColumn(notificationEndpoint.state),
  updated_at: requiredColumn(notificationEndpoint.updated_at),
  platform: typedColumn<RegistrationRow["platform"]>(notificationEndpoint.platform),
};

const deliveryColumns = {
  ...getTableColumns(delivery),
  updated_at: requiredColumn(delivery.updated_at),
  user_id: requiredColumn(delivery.user_id),
  dedupe_key: requiredColumn(delivery.dedupe_key),
  registration_id: requiredColumn(delivery.registration_id),
  task_id: requiredColumn(delivery.task_id),
  task_version: requiredColumn(delivery.task_version),
  category: requiredColumn(delivery.category),
  attempts: requiredColumn(delivery.attempts),
  status: typedColumn<TaskNotificationDeliveryRow["status"]>(delivery.status),
};

function preferenceValue(category: keyof TaskNotificationPreferences) {
  return sql<number>`COALESCE(json_extract(${user.task_notification_preferences}, ${`$.${category}`}), 1)`;
}

const preferenceColumns = {
  enabled: preferenceValue("enabled"),
  decisions: preferenceValue("decisions"),
  failures: preferenceValue("failures"),
  completions: preferenceValue("completions"),
  assignments: preferenceValue("assignments"),
};

function needsAttentionFrom(userId: number, completedRecently?: SQL) {
  return or(
    inArray(projectTask.status, ["blocked", "review"]),
    and(eq(projectTask.status, "backlog"), eq(projectTask.assignee_user_id, userId)),
    and(
      eq(projectTask.status, "done"),
      or(eq(projectTask.created_by_user_id, userId), eq(projectTask.assignee_user_id, userId)),
      completedRecently,
    ),
  );
}

function isTaskWorkspaceMember(userId: number) {
  return and(
    eq(resourceGrant.kind, "membership"),
    eq(resourceGrant.workspace_id, projectTask.workspace_id),
    eq(resourceGrant.user_id, userId),
  );
}

const DEFAULT_PREFERENCES: TaskNotificationPreferences = {
  enabled: true,
  decisions: true,
  failures: true,
  completions: true,
  assignments: true,
};

interface PreferenceRow {
  enabled: number | boolean;
  decisions: number | boolean;
  failures: number | boolean;
  completions: number | boolean;
  assignments: number | boolean;
}

interface RegistrationRow {
  id: string;
  user_id: number;
  installation_id: string;
  platform: "web";
  endpoint_hash: string;
  destination_json: unknown;
  state: "registered" | "failed" | "disabled";
  failure_code: string | null;
  updated_at: string;
}

export interface TaskInboxRow {
  task_id: string;
  task_version: number;
  project_id: string;
  workspace_id: string;
  project_name: string;
  objective: string;
  status: "backlog" | "blocked" | "review" | "done";
  blocked_reason: ProjectTaskBlockedReason | null;
  blocked_detail: string | null;
  assignee_user_id: number | null;
  created_by_user_id: number;
  conversation_id: string | null;
  updated_at: string;
  completed_at: string | null;
  read_at: string | null;
  unread_total: number;
}

export interface TaskNotificationDeliveryContext {
  delivery: TaskNotificationDeliveryRow;
  registration: RegistrationRow & {
    endpoint: string;
    p256dh: string | null;
    authSecret: string | null;
  };
  task: {
    id: string;
    workspaceId: string;
    projectId: string;
    attentionVersion: number;
    status: ProjectTaskStatus;
    blockedReason: ProjectTaskBlockedReason | null;
    assigneeUserId: number | null;
    createdByUserId: number;
  };
  hasWorkspaceAccess: boolean;
  preferences: TaskNotificationPreferences;
}

function toBoolean(value: number | boolean): boolean {
  return value === true || value === 1;
}

function formatPreferences(row: PreferenceRow | null | undefined): TaskNotificationPreferences {
  if (!row) {
    return DEFAULT_PREFERENCES;
  }

  return {
    enabled: toBoolean(row.enabled),
    decisions: toBoolean(row.decisions),
    failures: toBoolean(row.failures),
    completions: toBoolean(row.completions),
    assignments: toBoolean(row.assignments),
  };
}

function formatRegistration(row: RegistrationRow): TaskNotificationRegistration {
  return {
    id: row.id,
    installationId: row.installation_id,
    platform: row.platform,
    state: row.state,
    failureCode: row.failure_code,
    updatedAt: row.updated_at,
  };
}

const webDestinationSchema = z.object({
  endpoint: z.url().refine((url) => url.startsWith("https://")),
  p256dh: z.string(),
  authSecret: z.string().optional(),
  auth: z.string().optional(),
});

export class TaskNotificationRepository extends BaseRepository<Pick<IEnv, "DB" | "PRIVATE_KEY">> {
  async readWebDestination(userId: number, endpointId: string) {
    const row = await this.database
      .select({
        installation_id: requiredColumn(notificationEndpoint.installation_id),
        destination_json: notificationEndpoint.destination_json,
      })
      .from(notificationEndpoint)
      .where(
        and(
          eq(notificationEndpoint.user_id, userId),
          eq(notificationEndpoint.id, endpointId),
          eq(notificationEndpoint.platform, "web"),
          eq(notificationEndpoint.state, "registered"),
        ),
      )
      .get();

    return row ? this.decryptDestination(userId, row) : null;
  }

  private async decryptDestination(
    userId: number,
    row: Pick<RegistrationRow, "installation_id" | "destination_json">,
  ) {
    const encrypted =
      typeof row.destination_json === "string"
        ? safeParseJson(row.destination_json)
        : row.destination_json;

    if (!this.env.PRIVATE_KEY || !isEncryptedJsonPayload(encrypted)) {
      return null;
    }

    const decrypted = await decryptJsonPayload({
      keyMaterial: this.env.PRIVATE_KEY,
      encrypted,
      additionalData: `${userId}:web:${row.installation_id}`,
    });
    const parsed = webDestinationSchema.safeParse(decrypted);

    return parsed.success
      ? {
          endpoint: parsed.data.endpoint,
          p256dh: parsed.data.p256dh,
          auth: parsed.data.auth ?? parsed.data.authSecret,
        }
      : null;
  }

  async getPreferences(userId: number): Promise<TaskNotificationPreferences> {
    const row = await this.database
      .select(preferenceColumns)
      .from(user)
      .where(eq(user.id, userId))
      .get();

    return formatPreferences(row);
  }

  async updatePreferences(
    userId: number,
    updates: Partial<TaskNotificationPreferences>,
  ): Promise<TaskNotificationPreferences> {
    await this.database
      .update(user)
      .set({
        task_notification_preferences: sql`json_patch(COALESCE(${user.task_notification_preferences},
          '{}'), json(${JSON.stringify({ ...updates, updated_at: new Date().toISOString() })}))`,
        updated_at: keepValue(user.updated_at),
      })
      .where(eq(user.id, userId));

    return this.getPreferences(userId);
  }

  async listRegistrations(userId: number): Promise<TaskNotificationRegistration[]> {
    const rows = await this.database
      .select(registrationColumns)
      .from(notificationEndpoint)
      .where(
        and(eq(notificationEndpoint.platform, "web"), eq(notificationEndpoint.user_id, userId)),
      )
      .orderBy(desc(notificationEndpoint.updated_at));

    return rows.map(formatRegistration);
  }

  async upsertRegistration(
    userId: number,
    input: RegisterTaskNotification,
  ): Promise<TaskNotificationRegistration> {
    const endpoint = input.subscription.endpoint;
    const p256dh = input.subscription.keys.p256dh;
    const authSecret = input.subscription.keys.auth;
    const keyMaterial = this.env.PRIVATE_KEY;

    if (!keyMaterial) {
      throw new Error("Server encryption key is not configured");
    }

    const endpointHash = await sha256Hex(endpoint);
    const destination = await encryptJsonPayload({
      keyMaterial,
      payload: { endpoint, p256dh, authSecret },
      additionalData: `${userId}:${input.platform}:${input.installationId}`,
    });
    const id = generateId();

    await this.database.batch([
      this.database
        .delete(notificationEndpoint)
        .where(
          and(
            eq(notificationEndpoint.platform, input.platform),
            eq(notificationEndpoint.endpoint_hash, endpointHash),
            or(
              ne(notificationEndpoint.user_id, userId),
              ne(notificationEndpoint.installation_id, input.installationId),
            ),
          ),
        ),
      this.database
        .insert(notificationEndpoint)
        .values({
          id,
          user_id: userId,
          installation_id: input.installationId,
          platform: input.platform,
          endpoint_hash: endpointHash,
          destination_json: destination,
          state: "registered",
          failure_code: null,
          created_at: currentTimestamp,
          updated_at: currentTimestamp,
        })
        .onConflictDoUpdate({
          target: [
            notificationEndpoint.user_id,
            notificationEndpoint.platform,
            notificationEndpoint.installation_id,
          ],
          targetWhere: sql`platform = 'web'`,
          set: {
            endpoint_hash: excluded(notificationEndpoint.endpoint_hash),
            destination_json: excluded(notificationEndpoint.destination_json),
            state: "registered",
            failure_code: null,
          },
        }),
    ]);

    const row = await this.database
      .select(registrationColumns)
      .from(notificationEndpoint)
      .where(
        and(
          eq(notificationEndpoint.user_id, userId),
          eq(notificationEndpoint.platform, input.platform),
          eq(notificationEndpoint.installation_id, input.installationId),
        ),
      )
      .get();

    if (!row) {
      throw new Error("Notification registration was not persisted");
    }

    return formatRegistration(row);
  }

  async removeRegistration(userId: number, installationId: string): Promise<void> {
    await this.database
      .delete(notificationEndpoint)
      .where(
        and(
          eq(notificationEndpoint.user_id, userId),
          eq(notificationEndpoint.installation_id, installationId),
        ),
      );
  }

  async listInbox(userId: number, limit: number): Promise<TaskInboxRow[]> {
    const isUnread = isNull(userResourceState.read_at);

    return this.database
      .select({
        task_id: projectTask.id,
        task_version: projectTask.attention_version,
        project_id: projectTask.project_id,
        workspace_id: projectTask.workspace_id,
        project_name: project.name,
        objective: projectTask.objective,
        status: typedColumn<TaskInboxRow["status"]>(projectTask.status),
        blocked_reason: projectTask.blocked_reason,
        blocked_detail: projectTask.blocked_detail,
        assignee_user_id: projectTask.assignee_user_id,
        created_by_user_id: projectTask.created_by_user_id,
        conversation_id: projectTask.conversation_id,
        updated_at: requiredColumn(projectTask.updated_at),
        completed_at: projectTask.completed_at,
        read_at: userResourceState.read_at,
        unread_total: sql<number>`SUM(${isUnread}) OVER ()`,
      })
      .from(projectTask)
      .innerJoin(project, eq(project.id, projectTask.project_id))
      .innerJoin(resourceGrant, isTaskWorkspaceMember(userId))
      .leftJoin(
        userResourceState,
        and(
          eq(userResourceState.user_id, userId),
          eq(userResourceState.task_id, projectTask.id),
          eq(userResourceState.task_version, projectTask.attention_version),
        ),
      )
      .where(
        and(
          isNull(userResourceState.dismissed_at),
          eq(projectTask.kind, "task"),
          sql`json_extract(${projectTask.details}, '$.handoff.version') IS NOT ${projectTask.attention_version}`,
          needsAttentionFrom(
            userId,
            sql`datetime(${projectTask.completed_at}) >= datetime('now', '-30 days')`,
          ),
        ),
      )
      .orderBy(desc(isUnread), desc(projectTask.updated_at))
      .limit(limit);
  }

  async updateInboxReceipts(
    userId: number,
    itemIds: string[],
    action: "read" | "dismiss",
  ): Promise<number> {
    const acknowledgedAt = sql.identifier(action === "read" ? "read_at" : "dismissed_at");
    const statements = [...new Set(itemIds)].flatMap((itemId) => {
      const parsed = parseTaskInboxItemId(itemId);

      if (!parsed) {
        return [];
      }

      const isTaskVersion = and(
        eq(projectTask.id, parsed.taskId),
        eq(projectTask.attention_version, parsed.taskVersion),
      );

      return [
        this.database.run(sql`INSERT INTO user_resource_state
            (resource_type, user_id, task_id, task_version, ${acknowledgedAt})
          SELECT 'task', ${userId}, ${projectTask.id}, ${projectTask.attention_version}, CURRENT_TIMESTAMP
          FROM ${projectTask}
          JOIN ${resourceGrant} ON ${isTaskWorkspaceMember(userId)}
          WHERE ${and(isTaskVersion, needsAttentionFrom(userId))}
          ON CONFLICT(user_id, task_id, task_version) WHERE task_id IS NOT NULL
          DO UPDATE SET ${acknowledgedAt} = CURRENT_TIMESTAMP`),
      ];
    });

    if (statements.length === 0) {
      return 0;
    }

    const results = await this.executeStatements(statements);

    return results.reduce((total, result) => total + (result.meta.changes ?? 0), 0);
  }

  async createDeliveries(
    taskId: string,
    taskVersion: number,
    category: TaskNotificationCategory,
    userIds: readonly number[],
  ): Promise<string[]> {
    const ids = await Promise.all(
      [...new Set(userIds)].map(async (userId) => {
        const registrations = await this.database
          .select({ id: notificationEndpoint.id })
          .from(notificationEndpoint)
          .leftJoin(user, eq(user.id, notificationEndpoint.user_id))
          .where(
            and(
              eq(notificationEndpoint.platform, "web"),
              eq(notificationEndpoint.user_id, userId),
              eq(notificationEndpoint.state, "registered"),
              sql`COALESCE(json_extract(${user.task_notification_preferences}, '$.enabled'), 1) = 1`,
              sql`COALESCE(json_extract(${user.task_notification_preferences}, ${`$.${category}`}), 1) = 1`,
            ),
          );

        return Promise.all(
          registrations.map(async (registration) => {
            const id = generateId();
            const dedupeKey = `${registration.id}:${createTaskInboxItemId(taskId, taskVersion)}`;
            const result = await this.database
              .insert(delivery)
              .values({
                delivery_type: "task",
                id,
                dedupe_key: dedupeKey,
                registration_id: registration.id,
                user_id: userId,
                task_id: taskId,
                task_version: taskVersion,
                category,
                status: "pending",
                attempts: 0,
                created_at: currentTimestamp,
                updated_at: currentTimestamp,
              })
              .onConflictDoNothing();

            return (result.meta.changes ?? 0) > 0 ? id : null;
          }),
        );
      }),
    );

    return ids.flat().filter((id): id is string => id !== null);
  }

  async getDeliveryContext(deliveryId: string): Promise<TaskNotificationDeliveryContext | null> {
    const hasWorkspaceAccess = exists(
      this.database
        .select({ found: sql`1` })
        .from(resourceGrant)
        .where(
          and(
            eq(resourceGrant.kind, "membership"),
            eq(resourceGrant.workspace_id, projectTask.workspace_id),
            eq(resourceGrant.user_id, delivery.user_id),
          ),
        ),
    );
    const row = await this.database
      .select({
        delivery: deliveryColumns,
        registration: registrationColumns,
        task: {
          id: projectTask.id,
          workspaceId: projectTask.workspace_id,
          projectId: projectTask.project_id,
          attentionVersion: projectTask.attention_version,
          status: projectTask.status,
          blockedReason: projectTask.blocked_reason,
          assigneeUserId: projectTask.assignee_user_id,
          createdByUserId: projectTask.created_by_user_id,
        },
        hasWorkspaceAccess: sql<number>`${hasWorkspaceAccess}`,
        preferences: preferenceColumns,
      })
      .from(delivery)
      .innerJoin(
        notificationEndpoint,
        and(
          eq(notificationEndpoint.platform, "web"),
          eq(notificationEndpoint.id, delivery.registration_id),
        ),
      )
      .innerJoin(projectTask, eq(projectTask.id, delivery.task_id))
      .leftJoin(user, eq(user.id, delivery.user_id))
      .where(and(eq(delivery.delivery_type, "task"), eq(delivery.id, deliveryId)))
      .get();

    if (!row) {
      return null;
    }

    const userId = row.delivery.user_id;
    const destination = await this.decryptDestination(userId, row.registration);

    if (!destination) {
      throw new Error("Notification destination is invalid");
    }

    return {
      delivery: row.delivery,
      registration: {
        ...row.registration,
        user_id: userId,
        endpoint: destination.endpoint,
        p256dh: destination.p256dh,
        authSecret: destination.auth ?? null,
      },
      task: row.task,
      hasWorkspaceAccess: toBoolean(row.hasWorkspaceAccess),
      preferences: formatPreferences(row.preferences),
    };
  }

  async updateDelivery(
    deliveryId: string,
    updates: {
      status: "pending" | "delivered" | "failed" | "obsolete";
      providerMessageId?: string | null;
      failureCode?: string | null;
      nextAttemptAt?: string | null;
      incrementAttempts?: boolean;
    },
  ): Promise<void> {
    await this.database
      .update(delivery)
      .set({
        status: updates.status,
        provider_message_id: updates.providerMessageId ?? null,
        failure_code: updates.failureCode ?? null,
        next_attempt_at: updates.nextAttemptAt ?? null,
        attempts: sql`${delivery.attempts} + ${updates.incrementAttempts ? 1 : 0}`,
      })
      .where(and(eq(delivery.delivery_type, "task"), eq(delivery.id, deliveryId)));
  }

  async listPendingDeliveryIds(limit = 100): Promise<string[]> {
    const rows = await this.database
      .select({ id: delivery.id })
      .from(delivery)
      .where(
        and(
          eq(delivery.delivery_type, "task"),
          eq(delivery.status, "pending"),
          or(
            isNull(delivery.next_attempt_at),
            sql`datetime(${delivery.next_attempt_at}) <= datetime('now')`,
          ),
        ),
      )
      .orderBy(asc(delivery.created_at))
      .limit(limit);

    return rows.map((row) => row.id);
  }

  async markRegistrationFailed(registrationId: string, failureCode: string): Promise<void> {
    await this.database
      .update(notificationEndpoint)
      .set({ state: "failed", failure_code: failureCode })
      .where(
        and(eq(notificationEndpoint.platform, "web"), eq(notificationEndpoint.id, registrationId)),
      );
  }
}

export { DEFAULT_PREFERENCES };

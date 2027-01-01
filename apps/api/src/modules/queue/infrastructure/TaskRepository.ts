import type { TaskType, ScheduleType, TaskStatus } from "@ngriffin_uk/polychat-schemas";
import { generateId, hasDefinedValue } from "@ngriffin_uk/polychat-utility-core";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  notExists,
  notInArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { type Task, tasks, taskExecutions } from "~/infrastructure/database/schema";
import { keepValue, requiredColumn } from "~/infrastructure/database/sql";
import { publishUserEvent } from "~/modules/sync/application/conversation-events";
import type { IEnv } from "~/types";

export interface TaskTypeSummaryRow {
  task_type: string;
  running: number;
  waiting: number;
  scheduled: number;
  suspended: number;
  failed: number;
  completed: number;
  average_turnaround_ms: number | null;
  oldest_open: string | null;
}

export interface TaskOverviewRow {
  id: string;
  task_type: string;
  status: TaskStatus;
  user_id: number | null;
  priority: number;
  attempts: number;
  max_attempts: number;
  scheduled_at: string | null;
  last_attempted_at: string | null;
  completed_at: string | null;
  workflow_instance_id: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string | null;
}

export interface CreateTaskParams {
  id?: string;
  task_type: TaskType;
  user_id?: number;
  project_id?: string;
  task_data?: Record<string, any>;
  schedule_type?: ScheduleType;
  scheduled_at?: string;
  cron_expression?: string;
  priority?: number;
  metadata?: Record<string, any>;
  created_by: "system" | "user";
  status?: "pending" | "suspended";
}

export interface UpdateTaskParams {
  status?: "pending" | "queued" | "running" | "suspended" | "completed" | "failed" | "cancelled";
  workflow_instance_id?: string;
  attempts?: number;
  last_attempted_at?: string;
  completed_at?: string;
  error_message?: string;
}

const OPEN_STATUSES = ["pending", "queued", "running"] as const;

function belongsToConversation(conversationId: string): SQL {
  return sql`json_extract(${tasks.task_data}, '$.conversationId') = ${conversationId}`;
}

export class TaskRepository extends BaseRepository<Pick<IEnv, "DB">> {
  private announce(task: Task | null | undefined): void {
    if (task?.user_id) {
      publishUserEvent({ env: this.env }, task.user_id, "task.changed", {
        taskId: task.id,
        status: task.status,
      });
    }
  }

  private parseTask(task: Task): Task {
    return {
      ...task,
      task_data: task.task_data ? safeParseJson(task.task_data) : null,
      metadata: task.metadata ? safeParseJson(task.metadata) : null,
    };
  }

  private taskValues(params: CreateTaskParams): typeof tasks.$inferInsert {
    return {
      id: params.id ?? generateId(),
      task_type: params.task_type,
      user_id: params.user_id ?? null,
      project_id: params.project_id ?? null,
      task_data: params.task_data ? JSON.stringify(params.task_data) : null,
      schedule_type: params.schedule_type ?? "immediate",
      scheduled_at: params.scheduled_at ?? null,
      cron_expression: params.cron_expression ?? null,
      priority: params.priority ?? 5,
      metadata: params.metadata ? JSON.stringify(params.metadata) : null,
      created_by: params.created_by,
      status: params.status ?? "pending",
      workflow_instance_id: params.status === "suspended" ? null : generateId(),
      attempts: 0,
      max_attempts: 3,
    };
  }

  public async createTask(params: CreateTaskParams): Promise<Task | null> {
    const task = await this.database
      .insert(tasks)
      .values(this.taskValues(params))
      .returning()
      .get();

    if (!task) {
      return null;
    }

    this.announce(task);

    return this.parseTask(task);
  }

  public async createTaskIfAbsent(
    params: CreateTaskParams & { id: string },
  ): Promise<{ task: Task | null; created: boolean }> {
    const [inserted] = await this.database
      .insert(tasks)
      .values(this.taskValues({ ...params, status: "pending" }))
      .onConflictDoNothing()
      .returning();

    if (!inserted) {
      return { task: await this.getTaskById(params.id), created: false };
    }

    this.announce(inserted);

    return { task: this.parseTask(inserted), created: true };
  }

  public async getTaskById(taskId: string): Promise<Task | null> {
    const result = await this.database.select().from(tasks).where(eq(tasks.id, taskId)).get();

    if (!result) {
      return null;
    }

    return this.parseTask(result);
  }

  public async getTasksByUserId(userId: number, limit = 50): Promise<Task[]> {
    const result = await this.database
      .select()
      .from(tasks)
      .where(eq(tasks.user_id, userId))
      .orderBy(desc(tasks.created_at))
      .limit(limit);

    return result.map((task) => this.parseTask(task));
  }

  public async summariseTaskTypes(since: Date): Promise<TaskTypeSummaryRow[]> {
    const cutoff = since.toISOString();
    const isWaiting = inArray(tasks.status, ["pending", "queued"]);
    const completedSince = sql`${tasks.status} = 'completed'
      AND datetime(${tasks.completed_at}) >= datetime(${cutoff})`;
    const running = sql<number>`SUM(${tasks.status} = 'running')`;
    const waiting = sql<number>`SUM(${isWaiting} AND (${tasks.scheduled_at} IS NULL
      OR datetime(${tasks.scheduled_at}) <= datetime('now')))`;
    const failed = sql<number>`SUM(${tasks.status} = 'failed'
      AND datetime(${tasks.updated_at}) >= datetime(${cutoff}))`;

    return this.database
      .select({
        task_type: tasks.task_type,
        running,
        waiting,
        scheduled: sql<number>`SUM(${isWaiting} AND ${tasks.scheduled_at} IS NOT NULL
          AND datetime(${tasks.scheduled_at}) > datetime('now'))`,
        suspended: sql<number>`SUM(${tasks.status} = 'suspended')`,
        failed,
        completed: sql<number>`SUM(${completedSince})`,
        average_turnaround_ms: sql<number | null>`AVG(CASE WHEN ${completedSince}
          THEN (julianday(${tasks.completed_at}) - julianday(${tasks.created_at})) * 86400000 END)`,
        oldest_open: sql<
          string | null
        >`MIN(CASE WHEN ${inArray(tasks.status, OPEN_STATUSES)} THEN ${tasks.created_at} END)`,
      })
      .from(tasks)
      .where(
        or(
          inArray(tasks.status, [...OPEN_STATUSES, "suspended"]),
          sql`datetime(${tasks.updated_at}) >= datetime(${cutoff})`,
        ),
      )
      .groupBy(tasks.task_type)
      .orderBy(desc(running), desc(waiting), desc(failed), asc(tasks.task_type));
  }

  public async listRecentTasks(params: {
    statuses: readonly TaskStatus[];
    taskType?: string;
    limit: number;
  }): Promise<TaskOverviewRow[]> {
    return this.database
      .select({
        id: tasks.id,
        task_type: tasks.task_type,
        status: tasks.status,
        user_id: tasks.user_id,
        priority: requiredColumn(tasks.priority),
        attempts: requiredColumn(tasks.attempts),
        max_attempts: requiredColumn(tasks.max_attempts),
        scheduled_at: tasks.scheduled_at,
        last_attempted_at: tasks.last_attempted_at,
        completed_at: tasks.completed_at,
        workflow_instance_id: tasks.workflow_instance_id,
        error_message: tasks.error_message,
        created_at: tasks.created_at,
        updated_at: tasks.updated_at,
      })
      .from(tasks)
      .where(
        and(
          inArray(tasks.status, params.statuses),
          params.taskType === undefined ? undefined : sql`${tasks.task_type} = ${params.taskType}`,
        ),
      )
      .orderBy(desc(tasks.updated_at))
      .limit(params.limit);
  }

  public async getPendingTasks(limit: number, updatedBefore: Date): Promise<Task[]> {
    const result = await this.database
      .select()
      .from(tasks)
      .where(
        and(
          eq(tasks.status, "pending"),
          sql`datetime(${tasks.updated_at}) <= datetime(${updatedBefore.toISOString()})`,
        ),
      )
      .orderBy(desc(tasks.priority), asc(tasks.created_at))
      .limit(limit);

    return result.map((task) => this.parseTask(task));
  }

  public async updateTask(taskId: string, params: UpdateTaskParams): Promise<Task | null> {
    if (!hasDefinedValue(params)) {
      return null;
    }

    const task = await this.database
      .update(tasks)
      .set(params)
      .where(eq(tasks.id, taskId))
      .returning()
      .get();

    this.announce(task);

    return task ?? null;
  }

  public async settleSuspendedRecipeTask(params: {
    taskId: string;
    userId: number;
    status: "completed" | "failed" | "cancelled";
    completedAt: string;
    errorMessage?: string;
  }): Promise<Task | null> {
    const task = await this.database
      .update(tasks)
      .set({
        status: params.status,
        completed_at: params.completedAt,
        error_message: params.errorMessage ?? null,
      })
      .where(
        and(
          eq(tasks.id, params.taskId),
          eq(tasks.user_id, params.userId),
          eq(tasks.task_type, "recipe_execution"),
          eq(tasks.status, "suspended"),
        ),
      )
      .returning()
      .get();

    this.announce(task);

    return task ? this.parseTask(task) : null;
  }

  public async listSuspendedTasksForConversation(params: {
    taskType: TaskType;
    userId: number;
    conversationId: string;
    limit: number;
  }): Promise<Task[]> {
    const result = await this.database
      .select()
      .from(tasks)
      .where(
        and(
          eq(tasks.task_type, params.taskType),
          eq(tasks.user_id, params.userId),
          eq(tasks.status, "suspended"),
          belongsToConversation(params.conversationId),
        ),
      )
      .orderBy(asc(tasks.created_at), asc(tasks.id))
      .limit(params.limit);

    return result.map((task) => this.parseTask(task));
  }

  public async listSuspendedTasksUpdatedBefore(params: {
    taskType: TaskType;
    updatedBefore: string;
    limit: number;
  }): Promise<Task[]> {
    const result = await this.database
      .select()
      .from(tasks)
      .where(
        and(
          eq(tasks.task_type, params.taskType),
          eq(tasks.status, "suspended"),
          sql`datetime(${tasks.updated_at}) <= datetime(${params.updatedBefore})`,
        ),
      )
      .orderBy(asc(tasks.created_at), asc(tasks.id))
      .limit(params.limit);

    return result.map((task) => this.parseTask(task));
  }

  public async cancelSuspendedTask(params: {
    taskId: string;
    taskType: TaskType;
    userId: number;
  }): Promise<boolean> {
    const task = await this.database
      .update(tasks)
      .set({ status: "cancelled", completed_at: new Date().toISOString() })
      .where(
        and(
          eq(tasks.id, params.taskId),
          eq(tasks.task_type, params.taskType),
          eq(tasks.user_id, params.userId),
          eq(tasks.status, "suspended"),
        ),
      )
      .returning()
      .get();

    this.announce(task);

    return Boolean(task);
  }

  public async releaseNextSuspendedTaskForConversation(params: {
    taskType: TaskType;
    conversationId: string;
  }): Promise<Task | null> {
    const task = await this.database
      .update(tasks)
      .set({ status: "pending", workflow_instance_id: generateId(), attempts: 0 })
      .where(
        and(
          eq(
            tasks.id,
            this.database
              .select({ id: tasks.id })
              .from(tasks)
              .where(
                and(
                  eq(tasks.task_type, params.taskType),
                  eq(tasks.status, "suspended"),
                  belongsToConversation(params.conversationId),
                ),
              )
              .orderBy(asc(tasks.created_at), asc(tasks.id))
              .limit(1),
          ),
          notExists(
            this.database
              .select({ found: sql`1` })
              .from(tasks)
              .where(
                and(
                  eq(tasks.task_type, params.taskType),
                  inArray(tasks.status, OPEN_STATUSES),
                  belongsToConversation(params.conversationId),
                ),
              ),
          ),
        ),
      )
      .returning()
      .get();

    this.announce(task);

    return task ? this.parseTask(task) : null;
  }

  public async assignWorkflowInstance(taskId: string): Promise<Task | null> {
    const task = await this.database
      .update(tasks)
      .set({
        workflow_instance_id: sql`COALESCE(${tasks.workflow_instance_id}, ${generateId()})`,
        updated_at: keepValue(tasks.updated_at),
      })
      .where(and(eq(tasks.id, taskId), eq(tasks.status, "pending")))
      .returning()
      .get();

    return task ? this.parseTask(task) : null;
  }

  public async markTaskQueued(taskId: string, instanceId: string): Promise<void> {
    const task = await this.database
      .update(tasks)
      .set({ status: "queued" })
      .where(
        and(
          eq(tasks.id, taskId),
          eq(tasks.workflow_instance_id, instanceId),
          eq(tasks.status, "pending"),
        ),
      )
      .returning()
      .get();

    this.announce(task);
  }

  public async reopenTask(
    taskId: string,
    fromStatuses: readonly TaskStatus[],
  ): Promise<Task | null> {
    const task = await this.database
      .update(tasks)
      .set({
        status: "pending",
        workflow_instance_id: generateId(),
        execution_owner_token: null,
        attempts: 0,
        error_message: null,
        completed_at: null,
      })
      .where(and(eq(tasks.id, taskId), inArray(tasks.status, fromStatuses)))
      .returning()
      .get();

    this.announce(task);

    return task ? this.parseTask(task) : null;
  }

  public async beginAttempt(params: {
    taskId: string;
    instanceId: string;
    ownerToken: string;
  }): Promise<Task | null> {
    const task = await this.database
      .update(tasks)
      .set({
        status: "running",
        execution_owner_token: params.ownerToken,
        attempts: sql`${tasks.attempts} + 1`,
        last_attempted_at: new Date().toISOString(),
      })
      .where(
        and(
          eq(tasks.id, params.taskId),
          eq(tasks.workflow_instance_id, params.instanceId),
          inArray(tasks.status, OPEN_STATUSES),
        ),
      )
      .returning()
      .get();

    return task ? this.parseTask(task) : null;
  }

  public async takeOwnership(params: {
    taskId: string;
    instanceId: string;
    ownerToken: string;
  }): Promise<boolean> {
    const row = await this.database
      .update(tasks)
      .set({
        status: "running",
        execution_owner_token: params.ownerToken,
        updated_at: keepValue(tasks.updated_at),
      })
      .where(
        and(
          eq(tasks.id, params.taskId),
          eq(tasks.workflow_instance_id, params.instanceId),
          inArray(tasks.status, OPEN_STATUSES),
        ),
      )
      .returning({ id: tasks.id })
      .get();

    return row !== undefined;
  }

  public async isTaskExecutionOwner(params: {
    taskId: string;
    ownerToken: string;
  }): Promise<boolean> {
    const row = await this.database
      .select({ id: tasks.id })
      .from(tasks)
      .where(
        and(
          eq(tasks.id, params.taskId),
          eq(tasks.status, "running"),
          eq(tasks.execution_owner_token, params.ownerToken),
        ),
      )
      .get();

    return row !== undefined;
  }

  public async updateOwnedTask(
    taskId: string,
    ownerToken: string,
    params: UpdateTaskParams,
  ): Promise<Task | null> {
    const task = await this.database
      .update(tasks)
      .set({ ...params, execution_owner_token: null })
      .where(
        and(
          eq(tasks.id, taskId),
          eq(tasks.status, "running"),
          eq(tasks.execution_owner_token, ownerToken),
        ),
      )
      .returning()
      .get();

    this.announce(task);

    return task ? this.parseTask(task) : null;
  }

  public async cancelOpenTask(taskId: string): Promise<Task | null> {
    const task = await this.database
      .update(tasks)
      .set({ status: "cancelled", completed_at: new Date().toISOString() })
      .where(and(eq(tasks.id, taskId), notInArray(tasks.status, ["completed", "cancelled"])))
      .returning()
      .get();

    this.announce(task);

    return task ? this.parseTask(task) : null;
  }

  public async failStoppedWorkflowTask(
    taskId: string,
    instanceId: string,
    errorMessage: string,
  ): Promise<boolean> {
    const task = await this.database
      .update(tasks)
      .set({
        status: "failed",
        execution_owner_token: null,
        error_message: errorMessage,
        completed_at: new Date().toISOString(),
      })
      .where(
        and(
          eq(tasks.id, taskId),
          eq(tasks.workflow_instance_id, instanceId),
          inArray(tasks.status, OPEN_STATUSES),
        ),
      )
      .returning()
      .get();

    this.announce(task);

    return task !== undefined;
  }

  public async listOpenWorkflowTasksUpdatedBefore(cutoff: Date): Promise<Task[]> {
    const result = await this.database
      .select()
      .from(tasks)
      .where(
        and(
          inArray(tasks.status, ["queued", "running"]),
          isNotNull(tasks.workflow_instance_id),
          sql`datetime(${tasks.updated_at}) < datetime(${cutoff.toISOString()})`,
        ),
      )
      .orderBy(asc(tasks.created_at));

    return result.map((task) => this.parseTask(task));
  }

  public async sampleDueWorkflowTasks(updatedBefore: Date, limit: number): Promise<Task[]> {
    const result = await this.database
      .select()
      .from(tasks)
      .where(
        and(
          inArray(tasks.status, ["queued", "running"]),
          isNotNull(tasks.workflow_instance_id),
          sql`datetime(${tasks.updated_at}) < datetime(${updatedBefore.toISOString()})`,
          or(
            isNull(tasks.scheduled_at),
            sql`datetime(${tasks.scheduled_at}) < datetime(${updatedBefore.toISOString()})`,
          ),
        ),
      )
      .orderBy(sql`RANDOM()`)
      .limit(limit);

    return result.map((task) => this.parseTask(task));
  }

  public async deleteSettledTasksBefore(cutoff: Date, limit: number): Promise<number> {
    const settledTasks = this.database
      .select({ id: tasks.id })
      .from(tasks)
      .where(
        and(
          inArray(tasks.status, ["completed", "cancelled"]),
          eq(tasks.schedule_type, "immediate"),
          sql`datetime(COALESCE(${tasks.completed_at}, ${tasks.updated_at},
            ${tasks.created_at})) < datetime(${cutoff.toISOString()})`,
        ),
      )
      .limit(limit);
    const [, deleted] = await this.database.batch([
      this.database.delete(taskExecutions).where(inArray(taskExecutions.task_id, settledTasks)),
      this.database.delete(tasks).where(inArray(tasks.id, settledTasks)),
    ]);

    return deleted.meta.changes;
  }
}

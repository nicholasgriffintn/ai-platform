import type {
  ProjectTask,
  ProjectTaskDetails,
  ProjectTaskKind,
  ProjectTaskLink,
  ProjectTaskLinkKind,
  ProjectTaskPriority,
  WorkActor,
  ProjectTaskAssumption,
  ProjectTaskBlockedReason,
  ProjectTaskCompletion,
  ProjectTaskConstraints,
  ProjectTaskContext,
  ProjectTaskCriterion,
  ProjectTaskKillCondition,
  ProjectTaskRetrospective,
  ProjectFlow,
  ProjectTaskRunner,
  ProjectTaskSource,
  ProjectTaskStatus,
  ToolPermission,
} from "@ngriffin_uk/polychat-schemas";
import { generateId, hasDefinedValue } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { parseJsonColumn } from "@ngriffin_uk/polychat-utility-server/json";
import { escapeSqlLikePattern } from "@ngriffin_uk/polychat-utility-server/sql";
import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  inArray,
  isNull,
  notInArray,
  or,
  sql,
  isNotNull,
  ne,
} from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import {
  type ProjectTaskLinkRow,
  type ProjectTaskRow,
  project,
  projectTask,
  projectTaskLink,
  resourceGrant,
  tasks,
  projectTaskIntegration,
  scopedConfiguration,
} from "~/infrastructure/database/schema";
import { currentTimestamp, excluded, keepValue, isSame } from "~/infrastructure/database/sql";
import { publishProjectEvent } from "~/modules/sync/application/conversation-events";

export interface GlobalTaskSearchRow {
  id: string;
  key: string | null;
  objective: string;
  status: string;
  project_id: string;
  project_name: string;
  workspace_id: string;
  updated_at: string | null;
}

export interface CreateProjectTaskParams {
  id?: string;
  executionProfile?: "diff_review";
  projectId: string;
  workspaceId: string;
  objective: string;
  acceptanceCriteria?: ProjectTaskCriterion[];
  assumptions?: ProjectTaskAssumption[];
  killConditions?: ProjectTaskKillCondition[];
  expectedOutput?: string | null;
  context?: ProjectTaskContext | null;
  constraints?: ProjectTaskConstraints | null;
  dependsOnTaskIds?: string[];
  requireApprovalFor?: ToolPermission[];
  source: ProjectTaskSource;
  createdByUserId: number;
  assigneeUserId?: number | null;
  runner?: ProjectTaskRunner | null;
  stageId?: string | null;
  flowSnapshot?: ProjectFlow | null;
  tokenBudget?: number | null;
  originConversationId?: string | null;
  position: number;
  number?: number | null;
  key?: string | null;
  kind?: ProjectTaskKind;
  description?: string | null;
  priority?: ProjectTaskPriority;
  parentTaskId?: string | null;
  startAt?: string | null;
  dueAt?: string | null;
  reviewer?: WorkActor | null;
  details?: ProjectTaskDetails | null;
}

export interface ProjectTaskUpdateGuard {
  executionOwner?: { dispatchTaskId: string; ownerToken: string };
  fromStatuses?: readonly ProjectTaskStatus[];
}

export interface UpdateProjectTaskParams {
  objective?: string;
  acceptanceCriteria?: ProjectTaskCriterion[];
  assumptions?: ProjectTaskAssumption[];
  killConditions?: ProjectTaskKillCondition[];
  retrospective?: ProjectTaskRetrospective | null;
  expectedOutput?: string | null;
  context?: ProjectTaskContext | null;
  constraints?: ProjectTaskConstraints | null;
  dependsOnTaskIds?: string[];
  requireApprovalFor?: ToolPermission[];
  status?: ProjectTaskStatus;
  blockedReason?: ProjectTaskBlockedReason | null;
  blockedDetail?: string | null;
  stageId?: string | null;
  runner?: ProjectTaskRunner | null;
  assigneeUserId?: number | null;
  runnerIdentityUserId?: number | null;
  conversationId?: string | null;
  goalId?: string | null;
  dispatchTaskId?: string | null;
  runId?: string | null;
  completions?: ProjectTaskCompletion[];
  position?: number;
  tokenBudget?: number | null;
  tokensSpent?: number;
  startedAt?: string | null;
  completedAt?: string | null;
  description?: string | null;
  priority?: ProjectTaskPriority;
  parentTaskId?: string | null;
  startAt?: string | null;
  dueAt?: string | null;
  reviewer?: WorkActor | null;
  details?: ProjectTaskDetails | null;
}

export interface ListProjectTaskFilters {
  status?: ProjectTaskStatus;
  assigneeUserId?: number;
  includeDone?: boolean;
  kind?: ProjectTaskKind;
}

export interface ListWorkspaceTaskFilters {
  ownerTeammateId?: string;
  ownerOrResponsibleUserId?: number;
  reviewerTeammateId?: string;
  includeDone?: boolean;
  kind?: ProjectTaskKind;
}

function readOwner(row: ProjectTaskRow, runner: ProjectTaskRunner | null): WorkActor | null {
  if (runner?.teammateId) {
    return { type: "teammate", id: runner.teammateId };
  }

  return row.assignee_user_id ? { type: "person", userId: row.assignee_user_id } : null;
}

function formatProjectTaskLink(row: ProjectTaskLinkRow): ProjectTaskLink {
  return {
    id: row.id,
    fromTaskId: row.from_task_id,
    toTaskId: row.to_task_id,
    kind: row.kind,
    createdAt: row.created_at,
  };
}

function formatProjectTask(row: ProjectTaskRow): ProjectTask {
  const runner = parseJsonColumn<ProjectTaskRunner | null>(row.runner, null);

  return {
    id: row.id,
    projectId: row.project_id,
    workspaceId: row.workspace_id,
    key: row.key,
    number: row.number,
    kind: row.kind,
    description: row.description,
    priority: row.priority,
    parentTaskId: row.parent_task_id,
    startAt: row.start_at,
    dueAt: row.due_at,
    owner: readOwner(row, runner),
    reviewer: parseJsonColumn<WorkActor | null>(row.reviewer, null),
    details: parseJsonColumn<ProjectTaskDetails>(row.details, {}),
    objective: row.objective,
    executionProfile: row.execution_profile,
    status: row.status,
    source: row.source,
    blockedReason: row.blocked_reason,
    blockedDetail: row.blocked_detail,
    stageId: row.stage_id,
    flowSnapshot: parseJsonColumn<ProjectFlow | null>(row.flow_snapshot, null),
    runner,
    acceptanceCriteria: parseJsonColumn<ProjectTaskCriterion[]>(row.acceptance_criteria, []),
    assumptions: parseJsonColumn<ProjectTaskAssumption[]>(row.assumptions, []),
    killConditions: parseJsonColumn<ProjectTaskKillCondition[]>(row.kill_conditions, []),
    retrospective: parseJsonColumn<ProjectTaskRetrospective | null>(row.retrospective, null),
    expectedOutput: row.expected_output,
    context: parseJsonColumn<ProjectTaskContext | null>(row.context, null),
    constraints: parseJsonColumn<ProjectTaskConstraints | null>(row.constraints, null),
    dependsOnTaskIds: parseJsonColumn<string[]>(row.depends_on_task_ids, []),
    requireApprovalFor: parseJsonColumn<ToolPermission[]>(row.require_approval_for, []),
    createdByUserId: row.created_by_user_id,
    assigneeUserId: row.assignee_user_id,
    runnerIdentityUserId: row.runner_identity_user_id,
    conversationId: row.conversation_id,
    originConversationId: row.origin_conversation_id,
    goalId: row.goal_id,
    dispatchTaskId: row.dispatch_task_id,
    runId: row.run_id,
    completions: parseJsonColumn<ProjectTaskCompletion[]>(row.completions, []),
    position: row.position,
    tokenBudget: row.token_budget,
    tokensSpent: row.tokens_spent,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    attentionVersion: row.attention_version,
  };
}

function nextAttentionVersion(updates: UpdateProjectTaskParams) {
  const tracked = [
    { column: projectTask.status, value: updates.status },
    { column: projectTask.blocked_reason, value: updates.blockedReason },
    { column: projectTask.blocked_detail, value: updates.blockedDetail },
    { column: projectTask.assignee_user_id, value: updates.assigneeUserId },
    { column: projectTask.completed_at, value: updates.completedAt },
  ].filter(({ value }) => value !== undefined);

  if (tracked.length === 0) {
    return undefined;
  }

  const changed = or(...tracked.map(({ column, value }) => sql`${column} IS NOT ${value}`));

  return sql`${projectTask.attention_version} + CASE WHEN ${changed} THEN 1 ELSE 0 END`;
}

function matchesStatusGuard(updates: UpdateProjectTaskParams, guard: ProjectTaskUpdateGuard) {
  if (guard.fromStatuses) {
    return inArray(projectTask.status, [...guard.fromStatuses]);
  }

  return updates.status === undefined
    ? undefined
    : or(
        notInArray(projectTask.status, ["done", "cancelled"]),
        eq(projectTask.status, updates.status),
      );
}

export class ProjectTaskRepository extends BaseRepository {
  prepareTaskCreation(params: CreateProjectTaskParams) {
    return this.database.insert(projectTask).values({
      id: params.id ?? generateId(),
      project_id: params.projectId,
      workspace_id: params.workspaceId,
      objective: params.objective,
      execution_profile: params.executionProfile ?? null,
      acceptance_criteria: params.acceptanceCriteria ?? [],
      assumptions: params.assumptions ?? [],
      kill_conditions: params.killConditions ?? [],
      expected_output: params.expectedOutput ?? null,
      context: params.context ?? null,
      constraints: params.constraints ?? null,
      depends_on_task_ids: params.dependsOnTaskIds ?? [],
      require_approval_for: params.requireApprovalFor ?? [],
      completions: [],
      status: "backlog",
      source: params.source,
      created_by_user_id: params.createdByUserId,
      assignee_user_id: params.assigneeUserId ?? null,
      runner: params.runner ?? null,
      stage_id: params.stageId ?? null,
      flow_snapshot: params.flowSnapshot ?? null,
      token_budget: params.tokenBudget ?? null,
      origin_conversation_id: params.originConversationId ?? null,
      position: params.position,
      number: params.number ?? null,
      key: params.key ?? null,
      kind: params.kind ?? "task",
      description: params.description ?? null,
      priority: params.priority ?? "none",
      parent_task_id: params.parentTaskId ?? null,
      start_at: params.startAt ?? null,
      due_at: params.dueAt ?? null,
      reviewer: params.reviewer ?? null,
      details: params.details ?? null,
    });
  }

  async createTask(
    params: CreateProjectTaskParams,
  ): Promise<{ task: ProjectTask; created: boolean }> {
    const insert = this.prepareTaskCreation(params);
    const row = await (params.id ? insert.onConflictDoNothing({ target: projectTask.id }) : insert)
      .returning()
      .get();

    if (!row) {
      const existing = params.id ? await this.getTaskById(params.id) : null;

      if (
        existing &&
        existing.projectId === params.projectId &&
        existing.createdByUserId === params.createdByUserId
      ) {
        return { task: existing, created: false };
      }

      throw new AssistantError("Failed to create the task", ErrorType.DATABASE_ERROR);
    }

    return { task: formatProjectTask(row), created: true };
  }

  async getTaskById(taskId: string): Promise<ProjectTask | null> {
    const row = await this.database
      .select()
      .from(projectTask)
      .where(eq(projectTask.id, taskId))
      .get();

    return row ? formatProjectTask(row) : null;
  }

  async listOpenTasksForPullRequest(repository: string, number: number): Promise<ProjectTask[]> {
    const rows = await this.database
      .select()
      .from(projectTask)
      .where(
        and(
          sql`json_extract(${projectTask.details}, '$.pullRequest.repository') = ${repository.toLowerCase()}`,
          sql`json_extract(${projectTask.details}, '$.pullRequest.number') = ${number}`,
          notInArray(projectTask.status, ["done", "cancelled"]),
        ),
      )
      .limit(20);

    return rows.map(formatProjectTask);
  }

  async getTaskByReference(projectId: string, reference: string): Promise<ProjectTask | null> {
    const row = await this.database
      .select()
      .from(projectTask)
      .where(
        and(
          eq(projectTask.project_id, projectId),
          or(eq(projectTask.id, reference), eq(projectTask.key, reference.toUpperCase())),
        ),
      )
      .limit(1)
      .get();

    return row ? formatProjectTask(row) : null;
  }

  async touchTask(taskId: string): Promise<void> {
    await this.database
      .update(projectTask)
      .set({ updated_at: currentTimestamp })
      .where(eq(projectTask.id, taskId));
  }

  async getTaskByConversation(conversationId: string): Promise<ProjectTask | null> {
    const row = await this.database
      .select()
      .from(projectTask)
      .where(eq(projectTask.conversation_id, conversationId))
      .get();

    return row ? formatProjectTask(row) : null;
  }

  async listProjectTasks(
    projectId: string,
    filters: ListProjectTaskFilters = {},
  ): Promise<ProjectTask[]> {
    const excludesCancelled = !filters.status && !filters.includeDone;
    const rows = await this.database
      .select()
      .from(projectTask)
      .where(
        and(
          eq(projectTask.project_id, projectId),
          filters.status ? eq(projectTask.status, filters.status) : undefined,
          excludesCancelled ? ne(projectTask.status, "cancelled") : undefined,
          filters.assigneeUserId
            ? eq(projectTask.assignee_user_id, filters.assigneeUserId)
            : undefined,
          filters.kind ? eq(projectTask.kind, filters.kind) : undefined,
        ),
      )
      .orderBy(asc(projectTask.position), asc(projectTask.created_at));

    return rows.map(formatProjectTask);
  }

  async allocateTaskNumber(projectId: string): Promise<{ number: number; key: string }> {
    const row = await this.database
      .update(project)
      .set({
        task_sequence: sql`${project.task_sequence} + 1`,
        updated_at: keepValue(project.updated_at),
      })
      .where(eq(project.id, projectId))
      .returning({ task_sequence: project.task_sequence, task_prefix: project.task_prefix })
      .get();

    if (!row) {
      throw new AssistantError("Project not found", ErrorType.NOT_FOUND, 404);
    }

    return { number: row.task_sequence, key: `${row.task_prefix || "TSK"}-${row.task_sequence}` };
  }

  async listWorkspaceTasks(
    workspaceIds: readonly string[],
    filters: ListWorkspaceTaskFilters = {},
  ): Promise<ProjectTask[]> {
    if (workspaceIds.length === 0) {
      return [];
    }

    const runnerTeammateId = sql`json_extract(${projectTask.runner}, '$.teammateId')`;
    const ownership = or(
      filters.ownerTeammateId ? eq(runnerTeammateId, filters.ownerTeammateId) : undefined,
      filters.reviewerTeammateId
        ? and(
            sql`json_extract(${projectTask.reviewer}, '$.type') = 'teammate'`,
            sql`json_extract(${projectTask.reviewer}, '$.id') = ${filters.reviewerTeammateId}`,
            eq(projectTask.status, "review"),
          )
        : undefined,
      filters.ownerOrResponsibleUserId
        ? or(
            eq(projectTask.assignee_user_id, filters.ownerOrResponsibleUserId),
            and(
              eq(projectTask.runner_identity_user_id, filters.ownerOrResponsibleUserId),
              isNotNull(runnerTeammateId),
            ),
          )
        : undefined,
    );
    const rows = await this.database
      .select()
      .from(projectTask)
      .where(
        and(
          inArray(projectTask.workspace_id, [...workspaceIds]),
          filters.includeDone ? undefined : notInArray(projectTask.status, ["done", "cancelled"]),
          filters.kind ? eq(projectTask.kind, filters.kind) : undefined,
          ownership,
        ),
      )
      .orderBy(desc(projectTask.updated_at), desc(projectTask.created_at))
      .limit(500);

    return rows.map(formatProjectTask);
  }

  async listOpenProjectIds(
    workspaceId: string,
    ownerTeammateId: string | null,
    limit: number,
  ): Promise<string[]> {
    const rows = await this.database
      .selectDistinct({ project_id: projectTask.project_id })
      .from(projectTask)
      .where(
        and(
          eq(projectTask.workspace_id, workspaceId),
          notInArray(projectTask.status, ["done", "cancelled"]),
          or(
            sql`${ownerTeammateId} IS NULL`,
            sql`json_extract(${projectTask.runner}, '$.teammateId') = ${ownerTeammateId}`,
          ),
        ),
      )
      .limit(limit);

    return rows.map((row) => row.project_id);
  }

  async hasTeammateTaskUpdatedSince(
    workspaceId: string,
    teammateId: string,
    since: string,
  ): Promise<boolean> {
    const row = await this.database
      .select({ found: sql`1` })
      .from(projectTask)
      .where(
        and(
          eq(projectTask.workspace_id, workspaceId),
          sql`json_extract(${projectTask.runner}, '$.teammateId') = ${teammateId}`,
          sql`datetime(${projectTask.updated_at}) > datetime(${since})`,
        ),
      )
      .limit(1)
      .get();

    return Boolean(row);
  }

  async searchTasksForUser(
    userId: number,
    query: string,
    limit: number,
  ): Promise<GlobalTaskSearchRow[]> {
    const trimmedQuery = query.trim();
    const searchTerm = `%${escapeSqlLikePattern(trimmedQuery)}%`;

    return this.database
      .select({
        id: projectTask.id,
        key: projectTask.key,
        objective: projectTask.objective,
        status: projectTask.status,
        project_id: projectTask.project_id,
        project_name: project.name,
        workspace_id: projectTask.workspace_id,
        updated_at: projectTask.updated_at,
      })
      .from(projectTask)
      .innerJoin(project, and(eq(project.id, projectTask.project_id), isNull(project.archived_at)))
      .innerJoin(
        resourceGrant,
        and(
          eq(resourceGrant.kind, "membership"),
          eq(resourceGrant.workspace_id, projectTask.workspace_id),
          eq(resourceGrant.user_id, userId),
        ),
      )
      .where(
        and(
          sql`${trimmedQuery} <> ''`,
          or(
            eq(projectTask.key, sql`upper(${trimmedQuery})`),
            sql`${projectTask.objective} LIKE ${searchTerm} ESCAPE '\\'`,
          ),
        ),
      )
      .orderBy(
        sql`CASE WHEN ${projectTask.key} = upper(${trimmedQuery}) THEN 0 ELSE 1 END`,
        desc(sql`COALESCE(${projectTask.updated_at}, ${projectTask.created_at})`),
      )
      .limit(limit);
  }

  async listOpenTasksForInbox(workspaceIds: readonly string[]): Promise<ProjectTask[]> {
    if (workspaceIds.length === 0) {
      return [];
    }

    const rows = await this.database
      .select()
      .from(projectTask)
      .where(
        and(
          inArray(projectTask.workspace_id, workspaceIds),
          notInArray(projectTask.status, ["done", "cancelled"]),
          or(
            eq(projectTask.kind, "standup"),
            sql`json_extract(${projectTask.details}, '$.escalation') IS NOT NULL`,
            and(
              sql`json_extract(${projectTask.details}, '$.breakdown') IS NOT NULL`,
              sql`json_extract(${projectTask.details}, '$.breakdown.acceptedAt') IS NULL`,
            ),
          ),
        ),
      )
      .orderBy(desc(projectTask.updated_at))
      .limit(200);

    return rows.map(formatProjectTask);
  }

  async findOpenChannelCase(
    bindingId: string,
    threadKey: string | null,
  ): Promise<ProjectTask | null> {
    if (!threadKey) {
      return null;
    }

    const row = await this.database
      .select()
      .from(projectTask)
      .where(
        and(
          eq(projectTask.kind, "case"),
          notInArray(projectTask.status, ["done", "cancelled"]),
          sql`json_extract(${projectTask.details}, '$.case.channel.bindingId') = ${bindingId}`,
          sql`json_extract(${projectTask.details}, '$.case.channel.threadId') = ${threadKey}`,
        ),
      )
      .orderBy(desc(projectTask.created_at))
      .limit(1)
      .get();

    return row ? formatProjectTask(row) : null;
  }

  async listBlockedForRunner(
    runnerIdentityUserId: number,
    reason: ProjectTaskBlockedReason,
  ): Promise<ProjectTask[]> {
    const rows = await this.database
      .select()
      .from(projectTask)
      .where(
        and(
          eq(projectTask.status, "blocked"),
          eq(projectTask.blocked_reason, reason),
          eq(projectTask.runner_identity_user_id, runnerIdentityUserId),
        ),
      )
      .orderBy(asc(projectTask.position))
      .limit(50);

    return rows.map(formatProjectTask);
  }

  async listTasksByIds(taskIds: readonly string[]): Promise<ProjectTask[]> {
    if (taskIds.length === 0) {
      return [];
    }

    const rows = await this.database
      .select()
      .from(projectTask)
      .where(inArray(projectTask.id, taskIds));

    return rows.map(formatProjectTask);
  }

  async listChildren(taskId: string): Promise<ProjectTask[]> {
    const rows = await this.database
      .select()
      .from(projectTask)
      .where(eq(projectTask.parent_task_id, taskId))
      .orderBy(asc(projectTask.position), asc(projectTask.created_at));

    return rows.map(formatProjectTask);
  }

  async createLink(params: {
    workspaceId: string;
    fromTaskId: string;
    toTaskId: string;
    kind: ProjectTaskLinkKind;
  }): Promise<ProjectTaskLink> {
    const row = await this.database
      .insert(projectTaskLink)
      .values({
        id: generateId(),
        workspace_id: params.workspaceId,
        from_task_id: params.fromTaskId,
        to_task_id: params.toTaskId,
        kind: params.kind,
      })
      .onConflictDoUpdate({
        target: [projectTaskLink.from_task_id, projectTaskLink.to_task_id, projectTaskLink.kind],
        set: { kind: excluded(projectTaskLink.kind) },
      })
      .returning()
      .get();

    if (!row) {
      throw new AssistantError("Could not link those tasks", ErrorType.DATABASE_ERROR);
    }

    return formatProjectTaskLink(row);
  }

  async listLinks(taskId: string): Promise<ProjectTaskLink[]> {
    const rows = await this.database
      .select()
      .from(projectTaskLink)
      .where(or(eq(projectTaskLink.from_task_id, taskId), eq(projectTaskLink.to_task_id, taskId)))
      .orderBy(asc(projectTaskLink.created_at));

    return rows.map(formatProjectTaskLink);
  }

  async deleteLink(linkId: string, taskId: string): Promise<boolean> {
    const row = await this.database
      .delete(projectTaskLink)
      .where(
        and(
          eq(projectTaskLink.id, linkId),
          or(eq(projectTaskLink.from_task_id, taskId), eq(projectTaskLink.to_task_id, taskId)),
        ),
      )
      .returning({ id: projectTaskLink.id })
      .get();

    return Boolean(row);
  }

  async listAttentionTasks(
    workspaceIds: readonly string[],
    userId: number,
    limit: number,
  ): Promise<ProjectTask[]> {
    if (workspaceIds.length === 0) {
      return [];
    }

    const rows = await this.database
      .select()
      .from(projectTask)
      .where(
        and(
          inArray(projectTask.workspace_id, workspaceIds),
          or(
            inArray(projectTask.status, ["blocked", "review"]),
            and(eq(projectTask.status, "backlog"), eq(projectTask.assignee_user_id, userId)),
          ),
        ),
      )
      .orderBy(desc(projectTask.updated_at), desc(projectTask.created_at))
      .limit(limit);

    return rows.map(formatProjectTask);
  }

  async countActiveTasks(projectId: string): Promise<number> {
    const row = await this.database
      .select({ total: count() })
      .from(projectTask)
      .where(
        and(
          eq(projectTask.project_id, projectId),
          inArray(projectTask.status, ["queued", "running"]),
        ),
      )
      .get();

    return row?.total ?? 0;
  }

  async getMaxPosition(projectId: string): Promise<number> {
    const row = await this.database
      .select({ max_position: sql<number | null>`MAX(${projectTask.position})` })
      .from(projectTask)
      .where(eq(projectTask.project_id, projectId))
      .get();

    return row?.max_position ?? 0;
  }

  private isExecutionOwner(owner: NonNullable<ProjectTaskUpdateGuard["executionOwner"]>) {
    return and(
      eq(projectTask.dispatch_task_id, owner.dispatchTaskId),
      exists(
        this.database
          .select({ found: sql`1` })
          .from(tasks)
          .where(
            and(
              eq(tasks.id, owner.dispatchTaskId),
              eq(tasks.status, "running"),
              eq(tasks.execution_owner_token, owner.ownerToken),
            ),
          ),
      ),
    );
  }

  private isCoveredByReviewPolicy(policyRevision: string, ownerUserId: number) {
    const target = (path: string) =>
      sql`json_extract(${projectTaskIntegration.target}, ${`$.${path}`})`;

    return exists(
      this.database
        .select({ found: sql`1` })
        .from(scopedConfiguration)
        .innerJoin(
          projectTaskIntegration,
          and(
            eq(projectTaskIntegration.kind, "review"),
            eq(projectTaskIntegration.policy_id, scopedConfiguration.id),
            eq(projectTaskIntegration.project_id, scopedConfiguration.project_id),
            eq(projectTaskIntegration.workspace_id, scopedConfiguration.workspace_id),
          ),
        )
        .where(
          and(
            eq(scopedConfiguration.kind, "review_policy"),
            eq(scopedConfiguration.enabled, true),
            eq(scopedConfiguration.revision, policyRevision),
            eq(scopedConfiguration.owner_user_id, ownerUserId),
            eq(projectTaskIntegration.task_id, projectTask.id),
            eq(projectTaskIntegration.policy_revision, scopedConfiguration.revision),
            eq(projectTaskIntegration.owner_user_id, scopedConfiguration.owner_user_id),
            eq(projectTaskIntegration.workspace_id, projectTask.workspace_id),
            eq(scopedConfiguration.connection_id, target("connectionId")),
            eq(scopedConfiguration.target_kind, target("provider")),
            eq(scopedConfiguration.account_id, target("accountId")),
            eq(scopedConfiguration.target_id, target("repository")),
          ),
        ),
    );
  }

  async updateTask(
    taskId: string,
    updates: UpdateProjectTaskParams,
    guard: ProjectTaskUpdateGuard = {},
  ): Promise<ProjectTask | null> {
    const changes = {
      objective: updates.objective,
      acceptance_criteria: updates.acceptanceCriteria,
      assumptions: updates.assumptions,
      kill_conditions: updates.killConditions,
      retrospective: updates.retrospective,
      expected_output: updates.expectedOutput,
      context: updates.context,
      constraints: updates.constraints,
      depends_on_task_ids: updates.dependsOnTaskIds,
      require_approval_for: updates.requireApprovalFor,
      status: updates.status,
      blocked_reason: updates.blockedReason,
      blocked_detail: updates.blockedDetail,
      stage_id: updates.stageId,
      runner: updates.runner,
      assignee_user_id: updates.assigneeUserId,
      runner_identity_user_id: updates.runnerIdentityUserId,
      conversation_id: updates.conversationId,
      goal_id: updates.goalId,
      dispatch_task_id: updates.dispatchTaskId,
      run_id: updates.runId,
      completions: updates.completions,
      position: updates.position,
      token_budget: updates.tokenBudget,
      description: updates.description,
      priority: updates.priority,
      parent_task_id: updates.parentTaskId,
      start_at: updates.startAt,
      due_at: updates.dueAt,
      reviewer: updates.reviewer,
      details: updates.details,
      tokens_spent: updates.tokensSpent,
      started_at: updates.startedAt,
      completed_at: updates.completedAt,
    };

    if (!hasDefinedValue(changes)) {
      return this.getTaskById(taskId);
    }

    const row = await this.database
      .update(projectTask)
      .set({ ...changes, attention_version: nextAttentionVersion(updates) })
      .where(
        and(
          eq(projectTask.id, taskId),
          matchesStatusGuard(updates, guard),
          guard.executionOwner ? this.isExecutionOwner(guard.executionOwner) : undefined,
        ),
      )
      .returning()
      .get();

    if (!row) {
      return null;
    }

    const task = formatProjectTask(row);

    await publishProjectEvent({ env: this.env }, task.projectId, "project_task.changed", {
      taskId: task.id,
      status: task.status,
    });

    return task;
  }

  async queueTaskForRun(params: {
    taskId: string;
    projectId: string;
    runnerIdentityUserId: number;
    dispatchTaskId: string;
    runner: ProjectTaskRunner;
    tokenBudget: number;
    stageId?: string | null;
    expectedStatus: ProjectTaskStatus;
    expectedDispatchTaskId: string | null;
    automaticReviewPolicyRevision?: string;
  }): Promise<ProjectTask | null> {
    const row = await this.database
      .update(projectTask)
      .set({
        status: "queued",
        runner_identity_user_id: params.runnerIdentityUserId,
        dispatch_task_id: params.dispatchTaskId,
        runner: params.runner,
        token_budget: params.tokenBudget,
        stage_id: params.stageId ?? undefined,
        goal_id: null,
        blocked_reason: null,
        blocked_detail: null,
      })
      .where(
        and(
          eq(projectTask.id, params.taskId),
          eq(projectTask.project_id, params.projectId),
          eq(projectTask.status, params.expectedStatus),
          isSame(projectTask.dispatch_task_id, params.expectedDispatchTaskId),
          params.automaticReviewPolicyRevision
            ? this.isCoveredByReviewPolicy(
                params.automaticReviewPolicyRevision,
                params.runnerIdentityUserId,
              )
            : undefined,
        ),
      )
      .returning()
      .get();

    return row ? formatProjectTask(row) : null;
  }

  async claimQueuedTask(params: {
    taskId: string;
    projectId: string;
    runnerIdentityUserId: number;
    dispatchTaskId: string;
    executionOwnerToken: string;
    resumeInterrupted?: boolean;
  }): Promise<ProjectTask | null> {
    const row = await this.database
      .update(projectTask)
      .set({
        status: "running",
        blocked_reason: null,
        blocked_detail: null,
        started_at: sql`COALESCE(${projectTask.started_at}, CURRENT_TIMESTAMP)`,
      })
      .where(
        and(
          eq(projectTask.id, params.taskId),
          eq(projectTask.project_id, params.projectId),
          eq(projectTask.runner_identity_user_id, params.runnerIdentityUserId),
          eq(projectTask.dispatch_task_id, params.dispatchTaskId),
          or(
            eq(projectTask.status, "queued"),
            and(sql`${params.resumeInterrupted ? 1 : 0} = 1`, eq(projectTask.status, "running")),
          ),
          exists(
            this.database
              .select({ found: sql`1` })
              .from(tasks)
              .where(
                and(
                  eq(tasks.id, params.dispatchTaskId),
                  eq(tasks.status, "running"),
                  eq(tasks.execution_owner_token, params.executionOwnerToken),
                ),
              ),
          ),
        ),
      )
      .returning()
      .get();

    return row ? formatProjectTask(row) : null;
  }

  async failDispatch(params: {
    taskId: string;
    projectId: string;
    dispatchTaskId: string;
    detail: string;
  }): Promise<ProjectTask | null> {
    const row = await this.database
      .update(projectTask)
      .set({
        status: "blocked",
        blocked_reason: "dispatch_failed",
        blocked_detail: params.detail.slice(0, 500),
      })
      .where(
        and(
          eq(projectTask.id, params.taskId),
          eq(projectTask.project_id, params.projectId),
          eq(projectTask.dispatch_task_id, params.dispatchTaskId),
          inArray(projectTask.status, ["queued", "running"]),
        ),
      )
      .returning()
      .get();

    return row ? formatProjectTask(row) : null;
  }

  async deleteTask(taskId: string): Promise<void> {
    await this.database.delete(projectTask).where(eq(projectTask.id, taskId));
  }
}

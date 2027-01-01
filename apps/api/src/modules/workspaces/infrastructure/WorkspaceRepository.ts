import { authorise } from "@ngriffin_uk/polychat-library-policy";
import {
  LISTED_CONVERSATION_TYPES,
  sandboxDeliveryPolicyCreatesCommit,
} from "@ngriffin_uk/polychat-schemas";
import type {
  ConversationType,
  ModelTier,
  ProjectCapabilityKind,
  ProjectCodingEnvironment,
  WorkspaceRole,
} from "@ngriffin_uk/polychat-schemas";
import { deriveTaskPrefix, hasDefinedValue } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { escapeSqlLikePattern } from "@ngriffin_uk/polychat-utility-server/sql";
import {
  and,
  desc,
  eq,
  exists,
  getTableColumns,
  inArray,
  isNotNull,
  isNull,
  ne,
  not,
  notExists,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias, type SQLiteColumn } from "drizzle-orm/sqlite-core";

import { workspaceInvitationColumns } from "~/infrastructure/database/accessStorage";
import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { collectionReference } from "~/infrastructure/database/resource-storage";
import {
  conversation,
  message,
  project,
  resource,
  resourceCollection,
  resourceGrant,
  scopedConfiguration,
  taskExecutions,
  tasks,
  teammateContext,
  teammates,
  template,
  trainingExamples,
  usageEvent,
  user,
  userResourceState,
  workspace,
} from "~/infrastructure/database/schema";
import {
  currentTimestamp,
  excluded,
  keepValue,
  requiredColumn,
  typedColumn,
} from "~/infrastructure/database/sql";
import {
  isSnoozed,
  nextResponseArrived,
} from "~/modules/conversations/infrastructure/conversation-snooze";
import { workspaceAudience } from "~/modules/sync/application/audience";
import {
  publishProjectEvent,
  publishUserEvent,
  publishWorkspaceEvent,
} from "~/modules/sync/application/conversation-events";

const members = alias(resourceGrant, "members");

const workspaceSummaryColumns = {
  ...getTableColumns(workspace),
  setup_plan: typedColumn<WorkspaceSummaryRow["setup_plan"]>(workspace.setup_plan),
  lead_routines: typedColumn<WorkspaceSummaryRow["lead_routines"]>(workspace.lead_routines),
  system_models: typedColumn<WorkspaceSummaryRow["system_models"]>(workspace.system_models),
};

const projectColumns = {
  ...getTableColumns(project),
  coding_enabled: typedColumn<ProjectRow["coding_enabled"]>(project.coding_enabled),
  coding_should_commit: typedColumn<ProjectRow["coding_should_commit"]>(
    project.coding_should_commit,
  ),
  coding_delivery_policy: typedColumn<ProjectRow["coding_delivery_policy"]>(
    project.coding_delivery_policy,
  ),
  coding_environment_setup: typedColumn<ProjectRow["coding_environment_setup"]>(
    project.coding_environment_setup,
  ),
  coding_environment_cache: typedColumn<ProjectRow["coding_environment_cache"]>(
    project.coding_environment_cache,
  ),
  flow: typedColumn<ProjectRow["flow"]>(project.flow),
  standup: typedColumn<ProjectRow["standup"]>(project.standup),
};

const workspaceColumns = {
  ...getTableColumns(workspace),
  setup_plan: typedColumn<WorkspaceRow["setup_plan"]>(workspace.setup_plan),
  lead_routines: typedColumn<WorkspaceRow["lead_routines"]>(workspace.lead_routines),
  system_models: typedColumn<WorkspaceRow["system_models"]>(workspace.system_models),
};

export type WorkspaceChanges = Partial<
  Omit<
    typeof workspace.$inferInsert,
    | "id"
    | "model_permissions"
    | "model_permissions_updated_by"
    | "created_by"
    | "created_at"
    | "updated_at"
  >
>;

export type ProjectChanges = Partial<
  Omit<
    typeof project.$inferInsert,
    "id" | "workspace_id" | "task_sequence" | "created_by" | "created_at" | "updated_at"
  >
>;

interface NewProject {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  instructions: string;
  colour: string;
  defaultModelTier?: ModelTier | null;
  codingEnvironment?: ProjectCodingEnvironment | null;
  createdBy: number;
  taskPrefix?: string;
}

function projectValues(params: NewProject): typeof project.$inferInsert {
  const coding = params.codingEnvironment;

  return {
    id: params.id,
    workspace_id: params.workspaceId,
    name: params.name,
    description: params.description,
    instructions: params.instructions,
    colour: params.colour,
    coding_enabled: Boolean(coding),
    coding_installation_id: coding?.installationId ?? null,
    coding_repository: coding?.repository ?? null,
    coding_execution_provider: coding?.executionProvider ?? "polychat",
    coding_should_commit: coding ? sandboxDeliveryPolicyCreatesCommit(coding.deliveryPolicy) : true,
    coding_delivery_policy: coding?.deliveryPolicy ?? null,
    coding_environment_setup: coding?.environmentSetup ?? null,
    coding_environment_cache: null,
    coding_cache_generation: 0,
    coding_timeout_seconds: coding?.timeoutSeconds ?? 900,
    coding_inspection_window_seconds: coding?.inspectionWindowSeconds ?? 0,
    created_by: params.createdBy,
    default_model_tier: params.defaultModelTier ?? null,
    task_prefix: params.taskPrefix ?? deriveTaskPrefix(params.name),
  };
}

const WORKSPACE_INBOX_FIELDS = [
  "name",
  "lead_teammate_id",
  "setup_project_id",
  "setup_task_id",
  "setup_plan",
  "system_models",
] as const;

export interface WorkspaceRow {
  id: string;
  name: string;
  description: string;
  colour: string;
  mission?: string;
  monthly_credit_cap_micros?: number | null;
  lead_teammate_id?: string | null;
  setup_project_id?: string | null;
  setup_task_id?: string | null;
  setup_plan?: string | null;
  lead_routines?: string | null;
  system_models?: string | null;
  created_by: number;
  created_at: string;
  updated_at: string | null;
}

export interface WorkspaceSummaryRow extends WorkspaceRow {
  role: WorkspaceRole;
  member_count: number;
  project_count: number;
}

export interface GlobalWorkspaceSearchRow {
  id: string;
  name: string;
  description: string;
  updated_at: string | null;
}

export interface GlobalProjectSearchRow extends GlobalWorkspaceSearchRow {
  workspace_id: string;
  workspace_name: string;
}

export interface WorkspaceMemberRow {
  user_id: number;
  name: string | null;
  email: string;
  avatar_url: string | null;
  role: WorkspaceRole;
  joined_at: string;
}

export interface WorkspaceInvitationRow {
  id: string;
  workspace_id: string;
  email: string;
  role: Exclude<WorkspaceRole, "owner">;
  token_hash: string;
  status: "pending" | "accepted" | "revoked";
  invited_by: number;
  accepted_by: number | null;
  expires_at: string;
  accepted_at: string | null;
  created_at: string;
  updated_at: string | null;
}

export interface ProjectRow {
  id: string;
  workspace_id: string;
  name: string;
  description: string;
  instructions: string;
  colour: string;
  default_model_tier?: ModelTier | null;
  coding_enabled?: number;
  coding_execution_provider?: string;
  coding_installation_id?: number | null;
  coding_repository?: string | null;
  coding_should_commit?: number;
  coding_delivery_policy?: string | null;
  coding_environment_setup?: string | null;
  coding_environment_cache?: string | null;
  coding_cache_generation?: number;
  coding_timeout_seconds?: number;
  coding_inspection_window_seconds?: number;
  flow?: string | null;
  task_prefix?: string | null;
  task_sequence?: number;
  initiative_id?: string | null;
  standup?: string | null;
  standup_last_run_at?: string | null;
  created_by: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string | null;
  conversation_count: number;
  capability_count: number;
}

export interface ProjectCapabilityRow {
  id: string;
  project_id: string;
  kind: ProjectCapabilityKind;
  capability_id: string;
  configuration: string | Record<string, unknown> | null;
  excluded: number;
  created_by: number;
  created_at: string;
}

export interface ProjectReferenceRow {
  id: string;
  name: string;
}

export interface ProjectConversationRow {
  id: string;
  type: ConversationType;
  title: string | null;
  created_at: string;
  updated_at: string | null;
  last_message_at: string | null;
  message_count: number | null;
  created_by: number;
  created_by_name: string | null;
  created_by_avatar_url: string | null;
  is_pinned: number;
  is_unread: number;
  snoozed_until: string | null;
  snoozed_next_response_at: string | null;
  next_response_arrived: number;
  group: string | null;
}

function environmentCacheValue(path: "$.status" | "$.cacheKey" | "$.backup.id"): SQL {
  const cache = project.coding_environment_cache;

  return sql`json_extract(CASE WHEN json_valid(${cache}) THEN ${cache} ELSE '{}' END, ${path})`;
}

function keepWhileAttached(column: SQLiteColumn): SQL {
  return sql`CASE WHEN ${scopedConfiguration.attached} = 1 THEN ${column} ELSE ${excluded(column)} END`;
}

export class WorkspaceRepository extends BaseRepository {
  async createWorkspace(params: {
    id: string;
    name: string;
    description: string;
    colour: string;
    userId: number;
  }): Promise<void> {
    await this.database.batch([
      this.database.insert(workspace).values({
        id: params.id,
        name: params.name,
        description: params.description,
        colour: params.colour,
        created_by: params.userId,
      }),
      this.database.insert(resourceGrant).values({
        kind: "membership",
        workspace_id: params.id,
        user_id: params.userId,
        role: "owner",
      }),
    ]);
    publishUserEvent({ env: this.env }, params.userId, "attention.changed", {
      workspaceId: params.id,
    });
  }

  async listWorkspaces(userId: number): Promise<WorkspaceSummaryRow[]> {
    return this.database
      .select({
        ...workspaceSummaryColumns,
        role: requiredColumn(resourceGrant.role),
        member_count: sql<WorkspaceSummaryRow["member_count"]>`COUNT(DISTINCT ${members.user_id})`,
        project_count: sql<WorkspaceSummaryRow["project_count"]>`COUNT(DISTINCT ${project.id})`,
      })
      .from(workspace)
      .innerJoin(
        resourceGrant,
        and(
          eq(resourceGrant.kind, "membership"),
          eq(resourceGrant.workspace_id, workspace.id),
          eq(resourceGrant.user_id, userId),
        ),
      )
      .leftJoin(
        members,
        and(eq(members.kind, "membership"), eq(members.workspace_id, workspace.id)),
      )
      .leftJoin(project, and(eq(project.workspace_id, workspace.id), isNull(project.archived_at)))
      .groupBy(workspace.id, resourceGrant.role)
      .orderBy(desc(workspace.updated_at), desc(workspace.created_at));
  }

  async searchWorkspaces(
    userId: number,
    query: string,
    limit: number,
  ): Promise<GlobalWorkspaceSearchRow[]> {
    const trimmedQuery = query.trim();
    const searchTerm = `%${escapeSqlLikePattern(trimmedQuery)}%`;

    return this.database
      .select({
        id: workspace.id,
        name: workspace.name,
        description: workspace.description,
        updated_at: workspace.updated_at,
      })
      .from(workspace)
      .innerJoin(
        resourceGrant,
        and(
          eq(resourceGrant.kind, "membership"),
          eq(resourceGrant.workspace_id, workspace.id),
          eq(resourceGrant.user_id, userId),
        ),
      )
      .where(
        or(
          sql`${trimmedQuery} = ''`,
          sql`${workspace.name} LIKE ${searchTerm} ESCAPE '\\'`,
          sql`${workspace.description} LIKE ${searchTerm} ESCAPE '\\'`,
        ),
      )
      .orderBy(
        desc(sql`COALESCE(${workspace.updated_at}, ${workspace.created_at})`),
        desc(workspace.id),
      )
      .limit(limit);
  }

  async searchProjects(
    userId: number,
    query: string,
    limit: number,
  ): Promise<GlobalProjectSearchRow[]> {
    const trimmedQuery = query.trim();
    const searchTerm = `%${escapeSqlLikePattern(trimmedQuery)}%`;

    return this.database
      .select({
        id: project.id,
        workspace_id: project.workspace_id,
        workspace_name: workspace.name,
        name: project.name,
        description: project.description,
        updated_at: project.updated_at,
      })
      .from(project)
      .innerJoin(workspace, eq(workspace.id, project.workspace_id))
      .innerJoin(
        resourceGrant,
        and(
          eq(resourceGrant.kind, "membership"),
          eq(resourceGrant.workspace_id, workspace.id),
          eq(resourceGrant.user_id, userId),
        ),
      )
      .where(
        and(
          isNull(project.archived_at),
          or(
            sql`${trimmedQuery} = ''`,
            sql`${project.name} LIKE ${searchTerm} ESCAPE '\\'`,
            sql`${project.description} LIKE ${searchTerm} ESCAPE '\\'`,
          ),
        ),
      )
      .orderBy(desc(sql`COALESCE(${project.updated_at}, ${project.created_at})`), desc(project.id))
      .limit(limit);
  }

  async listProjectsWithStandup(): Promise<ProjectRow[]> {
    return this.database
      .select({
        ...projectColumns,
        conversation_count: sql<number>`0`,
        capability_count: sql<number>`0`,
      })
      .from(project)
      .where(
        and(
          isNull(project.archived_at),
          isNotNull(project.standup),
          sql`json_extract(${project.standup}, '$.enabled') = 1`,
        ),
      );
  }

  async listWorkspacesWithLead(): Promise<WorkspaceRow[]> {
    return this.database
      .select(workspaceColumns)
      .from(workspace)
      .where(and(isNotNull(workspace.lead_teammate_id), isNotNull(workspace.setup_project_id)));
  }

  async getWorkspace(workspaceId: string): Promise<WorkspaceRow | null> {
    return (
      (await this.database
        .select(workspaceColumns)
        .from(workspace)
        .where(eq(workspace.id, workspaceId))
        .get()) ?? null
    );
  }

  async findConversationWorkspaceId(conversationId: string): Promise<string | null> {
    const row = await this.database
      .select({ workspace_id: project.workspace_id })
      .from(conversation)
      .innerJoin(project, eq(project.id, conversation.project_id))
      .where(eq(conversation.id, conversationId))
      .get();

    return row?.workspace_id ?? null;
  }

  async getMembership(
    workspaceId: string,
    userId: number,
  ): Promise<{ role: WorkspaceRole } | null> {
    return (
      (await this.database
        .select({ role: requiredColumn(resourceGrant.role) })
        .from(resourceGrant)
        .where(
          and(
            eq(resourceGrant.kind, "membership"),
            eq(resourceGrant.workspace_id, workspaceId),
            eq(resourceGrant.user_id, userId),
          ),
        )
        .get()) ?? null
    );
  }

  async listMembers(workspaceId: string): Promise<WorkspaceMemberRow[]> {
    return this.database
      .select({
        user_id: user.id,
        name: user.name,
        email: user.email,
        avatar_url: user.avatar_url,
        role: requiredColumn(resourceGrant.role),
        joined_at: resourceGrant.created_at,
      })
      .from(resourceGrant)
      .innerJoin(
        user,
        and(eq(resourceGrant.kind, "membership"), eq(user.id, resourceGrant.user_id)),
      )
      .where(eq(resourceGrant.workspace_id, workspaceId))
      .orderBy(
        sql`CASE ${resourceGrant.role} WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END`,
        user.name,
        user.email,
      );
  }

  async updateMemberRole(
    workspaceId: string,
    userId: number,
    role: Exclude<WorkspaceRole, "owner">,
  ): Promise<void> {
    await this.database
      .update(resourceGrant)
      .set({ role, updated_at: keepValue(resourceGrant.updated_at) })
      .where(
        and(
          eq(resourceGrant.kind, "membership"),
          eq(resourceGrant.workspace_id, workspaceId),
          eq(resourceGrant.user_id, userId),
        ),
      );
    await this.publishAttentionChanged(workspaceId);
  }

  async removeMember(workspaceId: string, userId: number): Promise<void> {
    await this.database
      .delete(resourceGrant)
      .where(
        and(
          eq(resourceGrant.kind, "membership"),
          eq(resourceGrant.workspace_id, workspaceId),
          eq(resourceGrant.user_id, userId),
        ),
      );
    publishUserEvent({ env: this.env }, userId, "attention.changed", { workspaceId });
    await this.publishAttentionChanged(workspaceId);
  }

  async transferOwnership(
    workspaceId: string,
    currentOwnerUserId: number,
    newOwnerUserId: number,
  ): Promise<void> {
    const result = await this.database
      .update(resourceGrant)
      .set({
        role: sql`CASE WHEN ${resourceGrant.user_id} = ${currentOwnerUserId} THEN 'admin' ELSE 'owner' END`,
        updated_at: keepValue(resourceGrant.updated_at),
      })
      .where(
        and(
          eq(resourceGrant.kind, "membership"),
          eq(resourceGrant.workspace_id, workspaceId),
          inArray(resourceGrant.user_id, [currentOwnerUserId, newOwnerUserId]),
          sql`${this.database
            .select({ role: resourceGrant.role })
            .from(resourceGrant)
            .where(
              and(
                eq(resourceGrant.kind, "membership"),
                eq(resourceGrant.workspace_id, workspaceId),
                eq(resourceGrant.user_id, currentOwnerUserId),
              ),
            )} = 'owner'`,
          sql`${this.database
            .select({ role: resourceGrant.role })
            .from(resourceGrant)
            .where(
              and(
                eq(resourceGrant.kind, "membership"),
                eq(resourceGrant.workspace_id, workspaceId),
                eq(resourceGrant.user_id, newOwnerUserId),
              ),
            )} IN ('admin', 'member')`,
        ),
      );

    if (result.meta.changes !== 2) {
      throw new AssistantError(
        "Workspace ownership changed; reload and try again",
        ErrorType.CONFLICT_ERROR,
        409,
      );
    }

    await this.publishAttentionChanged(workspaceId);
  }

  async updateWorkspace(workspaceId: string, updates: WorkspaceChanges): Promise<void> {
    if (hasDefinedValue(updates)) {
      await this.database.update(workspace).set(updates).where(eq(workspace.id, workspaceId));
    }

    if (WORKSPACE_INBOX_FIELDS.some((field) => updates[field] !== undefined)) {
      await this.publishAttentionChanged(workspaceId);
    }
  }

  async deleteWorkspace(workspaceId: string): Promise<void> {
    const audience = this.env.USER_SYNC_COORDINATOR
      ? await workspaceAudience(this.env, workspaceId)
      : [];

    const projectIds = this.database
      .select({ id: project.id })
      .from(project)
      .where(eq(project.workspace_id, workspaceId));
    const conversationIds = this.database
      .select({ id: conversation.id })
      .from(conversation)
      .where(inArray(conversation.project_id, projectIds));

    await this.database.batch([
      this.database
        .update(resource)
        .set({ deleted_at: currentTimestamp })
        .where(
          and(
            eq(resource.resource_type, "memory"),
            isNull(resource.deleted_at),
            or(
              and(eq(resource.scope_type, "project"), inArray(resource.scope_id, projectIds)),
              inArray(
                resource.id,
                this.database
                  .select({ memory_document_id: teammateContext.memory_document_id })
                  .from(teammateContext)
                  .where(
                    and(
                      eq(teammateContext.scope_type, "project"),
                      inArray(teammateContext.scope_id, projectIds),
                    ),
                  ),
              ),
            ),
          ),
        ),
      this.database
        .delete(scopedConfiguration)
        .where(
          and(
            eq(scopedConfiguration.kind, "capability"),
            inArray(scopedConfiguration.project_id, projectIds),
          ),
        ),
      this.database
        .update(usageEvent)
        .set({ workspace_id: null, project_id: null })
        .where(eq(usageEvent.workspace_id, workspaceId)),
      this.database
        .update(conversation)
        .set({
          parent_conversation_id: null,
          parent_message_id: null,
          updated_at: keepValue(conversation.updated_at),
        })
        .where(inArray(conversation.parent_conversation_id, conversationIds)),
      this.database
        .delete(trainingExamples)
        .where(inArray(trainingExamples.conversation_id, conversationIds)),
      this.database.delete(message).where(inArray(message.conversation_id, conversationIds)),
      this.database.delete(conversation).where(inArray(conversation.project_id, projectIds)),
      this.database
        .delete(taskExecutions)
        .where(
          inArray(
            taskExecutions.task_id,
            this.database
              .select({ id: tasks.id })
              .from(tasks)
              .where(inArray(tasks.project_id, projectIds)),
          ),
        ),
      this.database.delete(tasks).where(inArray(tasks.project_id, projectIds)),
      this.database.delete(template).where(inArray(template.project_id, projectIds)),
      this.database
        .delete(teammates)
        .where(
          and(
            eq(teammates.owner_scope_type, "workspace"),
            eq(teammates.owner_scope_id, workspaceId),
          ),
        ),
      this.database.delete(workspace).where(eq(workspace.id, workspaceId)),
    ]);

    for (const userId of audience) {
      publishUserEvent({ env: this.env }, userId, "attention.changed", { workspaceId });
    }
  }

  async upsertInvitation(params: {
    id: string;
    workspaceId: string;
    email: string;
    role: Exclude<WorkspaceRole, "owner">;
    tokenHash: string;
    invitedBy: number;
    expiresAt: string;
  }): Promise<WorkspaceInvitationRow | null> {
    return (
      (await this.database
        .insert(resourceGrant)
        .values({
          kind: "invitation",
          id: params.id,
          workspace_id: params.workspaceId,
          email: params.email,
          role: params.role,
          token_hash: params.tokenHash,
          status: "pending",
          created_by_user_id: params.invitedBy,
          expires_at: params.expiresAt,
        })
        .onConflictDoUpdate({
          target: [resourceGrant.workspace_id, resourceGrant.email],
          targetWhere: sql`kind = 'invitation'`,
          set: {
            id: excluded(resourceGrant.id),
            role: excluded(resourceGrant.role),
            token_hash: excluded(resourceGrant.token_hash),
            status: "pending",
            created_by_user_id: excluded(resourceGrant.created_by_user_id),
            accepted_by: null,
            accepted_at: null,
            expires_at: excluded(resourceGrant.expires_at),
          },
        })
        .returning(workspaceInvitationColumns)
        .get()) ?? null
    );
  }

  async listInvitations(workspaceId: string): Promise<WorkspaceInvitationRow[]> {
    return this.database
      .select(workspaceInvitationColumns)
      .from(resourceGrant)
      .where(and(eq(resourceGrant.kind, "invitation"), eq(resourceGrant.workspace_id, workspaceId)))
      .orderBy(desc(resourceGrant.created_at));
  }

  async getInvitationByTokenHash(tokenHash: string): Promise<WorkspaceInvitationRow | null> {
    return (
      (await this.database
        .select(workspaceInvitationColumns)
        .from(resourceGrant)
        .where(and(eq(resourceGrant.kind, "invitation"), eq(resourceGrant.token_hash, tokenHash)))
        .get()) ?? null
    );
  }

  async acceptInvitation(invitation: WorkspaceInvitationRow, userId: number): Promise<void> {
    const [acceptResult, membershipResult] = await this.database.batch([
      this.database
        .update(resourceGrant)
        .set({
          status: "accepted",
          accepted_by: userId,
          accepted_at: currentTimestamp,
          token_hash: sql`'consumed:' || ${resourceGrant.id}`,
        })
        .where(
          and(
            eq(resourceGrant.kind, "invitation"),
            eq(resourceGrant.id, invitation.id),
            eq(resourceGrant.status, "pending"),
            eq(resourceGrant.token_hash, invitation.token_hash),
          ),
        ),
      this.database.run(sql`INSERT INTO resource_grant (kind, workspace_id, user_id, role)
        SELECT 'membership', workspace_id, ${userId}, role
        FROM resource_grant
        WHERE kind = 'invitation' AND id = ${invitation.id} AND status = 'accepted'
          AND accepted_by = ${userId} AND changes() = 1
        ON CONFLICT(workspace_id, user_id) WHERE kind = 'membership' DO NOTHING`),
    ]);

    if (!acceptResult?.success || acceptResult.meta.changes !== 1 || !membershipResult?.success) {
      throw new AssistantError(
        "Invitation is invalid or has already been used",
        ErrorType.CONFLICT_ERROR,
        409,
      );
    }

    publishUserEvent({ env: this.env }, userId, "attention.changed", {
      workspaceId: invitation.workspace_id,
    });
  }

  async revokeInvitation(workspaceId: string, invitationId: string): Promise<boolean> {
    const result = await this.database
      .update(resourceGrant)
      .set({ status: "revoked", token_hash: sql`'revoked:' || ${resourceGrant.id}` })
      .where(
        and(
          eq(resourceGrant.kind, "invitation"),
          eq(resourceGrant.id, invitationId),
          eq(resourceGrant.workspace_id, workspaceId),
          eq(resourceGrant.status, "pending"),
        ),
      );

    return result.meta.changes > 0;
  }

  async createProject(params: NewProject): Promise<void> {
    await this.database.insert(project).values(projectValues(params));
    await this.publishAttentionChanged(params.workspaceId);
  }

  async createProjectWithCapabilities(
    params: NewProject,
    capabilities: Array<{
      id: string;
      kind: ProjectCapabilityKind;
      capabilityId: string;
      configuration: Record<string, unknown>;
    }>,
  ): Promise<void> {
    await this.executeStatements([
      this.database.insert(project).values(projectValues(params)),
      ...capabilities.map((capability) =>
        this.database.insert(scopedConfiguration).values({
          kind: "capability",
          id: capability.id,
          project_id: params.id,
          target_kind: capability.kind,
          target_id: capability.capabilityId,
          payload: capability.configuration,
          created_by: params.createdBy,
          attached: true,
        }),
      ),
    ]);
    await this.publishAttentionChanged(params.workspaceId);
  }

  async listProjectNamesForWorkspaces(
    workspaceIds: readonly string[],
  ): Promise<Array<{ id: string; workspace_id: string; name: string }>> {
    if (workspaceIds.length === 0) {
      return [];
    }

    return this.database
      .select({ id: project.id, workspace_id: project.workspace_id, name: project.name })
      .from(project)
      .where(inArray(project.workspace_id, workspaceIds));
  }

  async listProjects(workspaceId: string): Promise<ProjectRow[]> {
    return this.database
      .select({
        ...projectColumns,
        conversation_count: sql<
          ProjectRow["conversation_count"]
        >`COUNT(DISTINCT ${conversation.id})`,
        capability_count: sql<
          ProjectRow["capability_count"]
        >`COUNT(DISTINCT ${scopedConfiguration.id})`,
      })
      .from(project)
      .leftJoin(
        conversation,
        and(eq(conversation.project_id, project.id), eq(conversation.is_archived, false)),
      )
      .leftJoin(
        scopedConfiguration,
        and(
          eq(scopedConfiguration.project_id, project.id),
          eq(scopedConfiguration.kind, "capability"),
          eq(scopedConfiguration.attached, true),
        ),
      )
      .where(and(eq(project.workspace_id, workspaceId), isNull(project.archived_at)))
      .groupBy(project.id)
      .orderBy(desc(project.updated_at), desc(project.created_at));
  }

  async getProject(projectId: string): Promise<ProjectRow | null> {
    return (
      (await this.database
        .select({
          ...projectColumns,
          conversation_count: sql<
            ProjectRow["conversation_count"]
          >`COUNT(DISTINCT ${conversation.id})`,
          capability_count: sql<
            ProjectRow["capability_count"]
          >`COUNT(DISTINCT ${scopedConfiguration.id})`,
        })
        .from(project)
        .leftJoin(
          conversation,
          and(eq(conversation.project_id, project.id), eq(conversation.is_archived, false)),
        )
        .leftJoin(
          scopedConfiguration,
          and(
            eq(scopedConfiguration.project_id, project.id),
            eq(scopedConfiguration.kind, "capability"),
            eq(scopedConfiguration.attached, true),
          ),
        )
        .where(and(eq(project.id, projectId), isNull(project.archived_at)))
        .groupBy(project.id)
        .get()) ?? null
    );
  }

  async updateProject(projectId: string, updates: ProjectChanges): Promise<void> {
    if (hasDefinedValue(updates)) {
      await this.database.update(project).set(updates).where(eq(project.id, projectId));
    }

    if (updates.name !== undefined || updates.archived_at !== undefined) {
      await publishProjectEvent({ env: this.env }, projectId, "attention.changed");
    }
  }

  async invalidateProjectEnvironmentCache(
    projectId: string,
    invalidatedCache: string | null,
  ): Promise<void> {
    await this.database
      .update(project)
      .set({
        coding_environment_cache: sql`${invalidatedCache}`,
        coding_cache_generation: sql`${project.coding_cache_generation} + 1`,
      })
      .where(eq(project.id, projectId));
  }

  async storeProjectEnvironmentCache(
    projectId: string,
    expectedGeneration: number,
    cacheKey: string,
    cache: string,
  ): Promise<boolean> {
    const result = await this.database
      .update(project)
      .set({ coding_environment_cache: sql`${cache}` })
      .where(
        and(
          eq(project.id, projectId),
          eq(project.coding_cache_generation, expectedGeneration),
          or(
            isNull(project.coding_environment_cache),
            sql`json_valid(${project.coding_environment_cache}) = 0`,
            sql`${environmentCacheValue("$.status")} <> 'ready'`,
            sql`${environmentCacheValue("$.cacheKey")} <> ${cacheKey}`,
          ),
        ),
      );

    return result.meta.changes > 0;
  }

  async touchProjectEnvironmentCache(
    projectId: string,
    expectedGeneration: number,
    backupId: string,
    cache: string,
  ): Promise<boolean> {
    const result = await this.database
      .update(project)
      .set({ coding_environment_cache: sql`${cache}` })
      .where(
        and(
          eq(project.id, projectId),
          eq(project.coding_cache_generation, expectedGeneration),
          sql`${environmentCacheValue("$.status")} = 'ready'`,
          sql`${environmentCacheValue("$.backup.id")} = ${backupId}`,
        ),
      );

    return result.meta.changes > 0;
  }

  async replaceProjectEnvironmentCache(
    projectId: string,
    expectedGeneration: number,
    expectedBackupId: string,
    cache: string,
  ): Promise<boolean> {
    const result = await this.database
      .update(project)
      .set({ coding_environment_cache: sql`${cache}` })
      .where(
        and(
          eq(project.id, projectId),
          eq(project.coding_cache_generation, expectedGeneration),
          sql`${environmentCacheValue("$.status")} = 'ready'`,
          sql`${environmentCacheValue("$.backup.id")} = ${expectedBackupId}`,
        ),
      );

    return result.meta.changes > 0;
  }

  async listProjectCapabilities(projectId: string): Promise<ProjectCapabilityRow[]> {
    return this.database
      .select({
        id: scopedConfiguration.id,
        project_id: requiredColumn(scopedConfiguration.project_id),
        kind: typedColumn<ProjectCapabilityRow["kind"]>(scopedConfiguration.target_kind),
        capability_id: requiredColumn(scopedConfiguration.target_id),
        configuration: scopedConfiguration.payload,
        excluded: typedColumn<ProjectCapabilityRow["excluded"]>(scopedConfiguration.excluded),
        created_by: requiredColumn(scopedConfiguration.created_by),
        created_at: scopedConfiguration.created_at,
      })
      .from(scopedConfiguration)
      .where(
        and(
          eq(scopedConfiguration.kind, "capability"),
          eq(scopedConfiguration.attached, true),
          eq(scopedConfiguration.project_id, projectId),
        ),
      )
      .orderBy(scopedConfiguration.created_at);
  }

  async listProjectsWithCapability(
    kind: ProjectCapabilityKind,
    capabilityId: string,
  ): Promise<ProjectReferenceRow[]> {
    return this.database
      .selectDistinct({ id: project.id, name: project.name })
      .from(project)
      .innerJoin(
        scopedConfiguration,
        and(
          eq(scopedConfiguration.project_id, project.id),
          eq(scopedConfiguration.kind, "capability"),
          eq(scopedConfiguration.attached, true),
        ),
      )
      .where(
        and(
          eq(scopedConfiguration.target_kind, kind),
          eq(scopedConfiguration.target_id, capabilityId),
          isNull(project.archived_at),
        ),
      )
      .orderBy(project.name);
  }

  async listProjectsWithFlowStageTeammate(teammateId: string): Promise<ProjectReferenceRow[]> {
    return this.database
      .select({ id: project.id, name: project.name })
      .from(project)
      .where(
        and(
          isNull(project.archived_at),
          isNotNull(project.flow),
          sql`json_valid(${project.flow})`,
          exists(
            sql`(SELECT 1 FROM json_each(${project.flow}, '$.stages') stage
              WHERE json_extract(stage.value, '$.teammateId') = ${teammateId})`,
          ),
        ),
      )
      .orderBy(project.name);
  }

  async addProjectCapability(params: {
    id: string;
    projectId: string;
    kind: ProjectCapabilityKind;
    capabilityId: string;
    configuration?: Record<string, unknown>;
    createdBy: number;
    excluded?: boolean;
  }): Promise<void> {
    const result = await this.database
      .insert(scopedConfiguration)
      .values({
        kind: "capability",
        id: params.id,
        project_id: params.projectId,
        target_kind: params.kind,
        target_id: params.capabilityId,
        payload: params.configuration ?? {},
        created_by: params.createdBy,
        excluded: params.excluded,
        attached: true,
      })
      .onConflictDoUpdate({
        target: [
          scopedConfiguration.scope_type,
          scopedConfiguration.scope_id,
          scopedConfiguration.target_kind,
          scopedConfiguration.target_id,
        ],
        targetWhere: sql`kind = 'capability'`,
        set: {
          id: keepWhileAttached(scopedConfiguration.id),
          created_by: keepWhileAttached(scopedConfiguration.created_by),
          configuration_created_at: sql`COALESCE(${scopedConfiguration.configuration_created_at},
            ${scopedConfiguration.created_at})`,
          created_at: keepWhileAttached(scopedConfiguration.created_at),
          attached: true,
          excluded: excluded(scopedConfiguration.excluded),
          payload: excluded(scopedConfiguration.payload),
        },
        setWhere: or(
          eq(scopedConfiguration.attached, false),
          inArray(scopedConfiguration.target_kind, ["tool", "connector"]),
          eq(scopedConfiguration.created_by, excluded(scopedConfiguration.created_by)),
        ),
      });

    if (result.meta.changes === 0) {
      throw new AssistantError(
        "Only the member who attached this capability can manage it",
        ErrorType.FORBIDDEN,
        403,
      );
    }
  }

  async removeProjectCapabilityByCapabilityId(
    projectId: string,
    kind: ProjectCapabilityKind,
    capabilityId: string,
  ): Promise<void> {
    await this.database
      .update(scopedConfiguration)
      .set({ attached: false, updated_at: keepValue(scopedConfiguration.updated_at) })
      .where(
        and(
          eq(scopedConfiguration.kind, "capability"),
          eq(scopedConfiguration.project_id, projectId),
          eq(scopedConfiguration.target_kind, kind),
          eq(scopedConfiguration.target_id, capabilityId),
        ),
      );
  }

  async removeProjectCapability(projectId: string, capabilityId: string): Promise<void> {
    await this.database
      .delete(scopedConfiguration)
      .where(
        and(
          eq(scopedConfiguration.kind, "capability"),
          eq(scopedConfiguration.project_id, projectId),
          eq(scopedConfiguration.id, capabilityId),
        ),
      );
  }

  async listProjectConversations(
    projectId: string,
    userId: number,
  ): Promise<ProjectConversationRow[]> {
    return this.database
      .select({
        id: conversation.id,
        type: conversation.type,
        title: conversation.title,
        created_at: conversation.created_at,
        updated_at: conversation.updated_at,
        last_message_at: conversation.last_message_at,
        message_count: conversation.message_count,
        created_by: user.id,
        created_by_name: user.name,
        created_by_avatar_url: user.avatar_url,
        is_pinned: sql<
          ProjectConversationRow["is_pinned"]
        >`COALESCE(${userResourceState.is_pinned}, 0)`,
        is_unread: sql<
          ProjectConversationRow["is_unread"]
        >`COALESCE(${userResourceState.is_unread}, 0)`,
        snoozed_until: userResourceState.snoozed_until,
        snoozed_next_response_at: userResourceState.snoozed_next_response_at,
        next_response_arrived: nextResponseArrived(this.database),
        group: sql<ProjectConversationRow["group"]>`${this.database
          .select({
            reference: collectionReference,
          })
          .from(resourceCollection)
          .where(
            and(
              eq(resourceCollection.collection_type, "conversation"),
              eq(resourceCollection.id, conversation.group_id),
              eq(resourceCollection.project_id, conversation.project_id),
            ),
          )}`,
      })
      .from(conversation)
      .innerJoin(user, eq(user.id, conversation.user_id))
      .leftJoin(
        userResourceState,
        and(
          eq(userResourceState.conversation_id, conversation.id),
          eq(userResourceState.user_id, userId),
        ),
      )
      .where(
        and(
          eq(conversation.project_id, projectId),
          eq(conversation.is_archived, false),
          inArray(conversation.type, LISTED_CONVERSATION_TYPES),
          notExists(
            this.database
              .select({ found: sql`1` })
              .from(teammateContext)
              .where(
                and(
                  eq(teammateContext.home_conversation_id, conversation.id),
                  ne(teammateContext.actor_user_id, userId),
                ),
              ),
          ),
          not(isSnoozed(this.database)),
        ),
      )
      .orderBy(
        desc(sql`COALESCE(${userResourceState.is_pinned}, 0)`),
        desc(
          sql`COALESCE(${conversation.last_message_at}, ${conversation.updated_at}, ${conversation.created_at})`,
        ),
        desc(conversation.id),
      )
      .limit(50);
  }

  async canAccessConversation(conversationId: string, userId: number): Promise<boolean> {
    const row = await this.database
      .select({
        user_id: conversation.user_id,
        project_id: conversation.project_id,
        plan_id: user.plan_id,
        member_user_id: resourceGrant.user_id,
        teammate_actor_id: teammateContext.actor_user_id,
      })
      .from(conversation)
      .innerJoin(user, eq(user.id, userId))
      .leftJoin(project, eq(project.id, conversation.project_id))
      .leftJoin(
        resourceGrant,
        and(
          eq(resourceGrant.kind, "membership"),
          eq(resourceGrant.workspace_id, project.workspace_id),
          eq(resourceGrant.user_id, user.id),
        ),
      )
      .leftJoin(teammateContext, eq(teammateContext.home_conversation_id, conversation.id))
      .where(eq(conversation.id, conversationId))
      .get();

    if (!row) {
      return false;
    }

    return authorise("conversation.access", {
      actorId: String(userId),
      ownerId: String(row.user_id),
      project: row.project_id !== null,
      plan: row.plan_id ?? "",
      member: row.member_user_id !== null,
      teammateActorId: row.teammate_actor_id === null ? "" : String(row.teammate_actor_id),
    }).allowed;
  }

  private async publishAttentionChanged(workspaceId: string): Promise<void> {
    await publishWorkspaceEvent({ env: this.env }, workspaceId, "attention.changed");
  }
}

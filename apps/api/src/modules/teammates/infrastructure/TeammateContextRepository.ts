import {
  parseTeammateApprovalStreaks,
  parseTeammateStandingApprovals,
  teammateConnectionGrantSchema,
  type TeammateApprovalStreak,
  type TeammateAutonomyLevel,
  type TeammateConnectionGrant,
  type TeammateContext,
  type TeammateContextScope,
  type TeammateStandingApproval,
} from "@ngriffin_uk/polychat-schemas";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  inArray,
  isNull,
  lt,
  ne,
  or,
  sql,
  type SQL,
  type SQLWrapper,
} from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import {
  type TeammateConnectionGrantRow,
  type TeammateContextRow,
  conversation,
  project,
  resource,
  resourceGrant,
  resourceRevision,
  teammateContext,
  teammates,
  template,
  userResourceState,
} from "~/infrastructure/database/schema";
import { excluded, keepValue, requiredColumn } from "~/infrastructure/database/sql";
import type { IEnv } from "~/types";

const teammateConnectionGrantColumns = {
  ...getTableColumns(resourceGrant),
  context_id: requiredColumn(resourceGrant.context_id),
  connection_id: requiredColumn(resourceGrant.connection_id),
  allowed_operations: requiredColumn(resourceGrant.allowed_operations),
};

const isProjectContext = and(
  eq(teammateContext.scope_type, "project"),
  eq(teammateContext.scope_id, project.id),
);
const recipeContextId = sql`json_extract(${template.configuration}, '$.teammateContextId')`;

function formatContext(row: TeammateContextRow): TeammateContext {
  return {
    id: row.id,
    teammateId: row.teammate_id,
    actorUserId: row.actor_user_id,
    scope: { type: row.scope_type, id: row.scope_id },
    homeConversationId: row.home_conversation_id,
    memoryDocumentId: row.memory_document_id,
    status: row.status,
    autonomyLevel: row.autonomy_level ?? null,
    standingApprovals: parseTeammateStandingApprovals(row.standing_approvals),
    approvalStreaks: parseTeammateApprovalStreaks(row.approval_streaks),
    pausedUntil: row.paused_until ?? null,
    monthlyCreditCapMicros: row.monthly_credit_cap_micros ?? null,
    ownerSeenAt: row.owner_seen_at ?? row.created_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function formatGrant(row: TeammateConnectionGrantRow): TeammateConnectionGrant {
  const allowedOperations = teammateConnectionGrantSchema.shape.allowedOperations
    .catch([])
    .parse(
      typeof row.allowed_operations === "string"
        ? safeParseJson<unknown>(row.allowed_operations)
        : row.allowed_operations,
    );

  return {
    id: row.id,
    contextId: row.context_id,
    connectionId: row.connection_id,
    allowedOperations,
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface TeammateThreadActivity {
  teammateId: string;
  conversationId: string;
  lastActivityAt: string;
  unread: boolean;
}

export class TeammateContextRepository extends BaseRepository<Pick<IEnv, "DB">> {
  async listPersonalThreadsWithMessages(
    actorUserId: number,
    excludedTeammateId: string,
  ): Promise<TeammateThreadActivity[]> {
    const rows = await this.database
      .select({
        teammate_id: teammateContext.teammate_id,
        conversation_id: teammateContext.home_conversation_id,
        last_activity_at: sql<string>`COALESCE(${conversation.last_message_at},
          ${conversation.updated_at}, ${conversation.created_at})`,
        is_unread: sql<number>`COALESCE(${userResourceState.is_unread}, 0)`,
      })
      .from(teammateContext)
      .innerJoin(conversation, eq(conversation.id, teammateContext.home_conversation_id))
      .leftJoin(
        userResourceState,
        and(
          eq(userResourceState.conversation_id, conversation.id),
          eq(userResourceState.user_id, teammateContext.actor_user_id),
        ),
      )
      .where(
        and(
          eq(teammateContext.actor_user_id, actorUserId),
          eq(teammateContext.scope_type, "personal"),
          ne(teammateContext.status, "archived"),
          ne(teammateContext.teammate_id, excludedTeammateId),
          sql`COALESCE(${conversation.is_archived}, 0) = 0`,
          sql`COALESCE(${conversation.message_count}, 0) > 0`,
        ),
      );

    return rows.map((row) => ({
      teammateId: row.teammate_id,
      conversationId: row.conversation_id,
      lastActivityAt: row.last_activity_at,
      unread: row.is_unread === 1,
    }));
  }

  async createWithResources(params: {
    id: string;
    teammateId: string;
    actorUserId: number;
    scope: TeammateContextScope;
    homeConversationId: string;
    homeConversationType: "chat" | "poly";
    autonomyLevel: TeammateAutonomyLevel | null;
    memoryDocumentId: string;
    memoryDocumentName: string;
  }): Promise<TeammateContext> {
    const revisionId = generateId();
    const statements = [
      this.database.insert(resource).values({
        resource_type: "memory",
        id: params.memoryDocumentId,
        scope_type: "personal",
        scope_id: String(params.actorUserId),
        kind: "teammate_context",
        title: params.memoryDocumentName,
        content: "",
        revision: 1,
        created_by_user_id: params.actorUserId,
      }),
      this.database.insert(resourceRevision).values({
        resource_type: "memory",
        id: revisionId,
        document_id: params.memoryDocumentId,
        revision: 1,
        text_content: "",
        change_note: "Created",
        created_by: params.actorUserId,
      }),
      this.database.insert(conversation).values({
        id: params.homeConversationId,
        user_id: params.actorUserId,
        type: params.homeConversationType,
        title: sql`${this.database
          .select({ name: teammates.name })
          .from(teammates)
          .where(eq(teammates.id, params.teammateId))}`,
        project_id: params.scope.type === "project" ? params.scope.id : null,
        permission_mode: "auto_accept_edits",
      }),
      this.database.insert(teammateContext).values({
        id: params.id,
        teammate_id: params.teammateId,
        actor_user_id: params.actorUserId,
        scope_type: params.scope.type,
        scope_id: params.scope.id,
        home_conversation_id: params.homeConversationId,
        memory_document_id: params.memoryDocumentId,
        autonomy_level: params.autonomyLevel,
        owner_seen_at: new Date().toISOString(),
      }),
    ];

    await this.executeStatements(statements);
    const created = await this.getById(params.id);

    if (!created) {
      throw new Error("Teammate context was not created");
    }

    return created;
  }

  async getById(id: string): Promise<TeammateContext | null> {
    const row = await this.database
      .select()
      .from(teammateContext)
      .where(eq(teammateContext.id, id))
      .get();

    return row ? formatContext(row) : null;
  }

  async getByIdentity(params: {
    teammateId: string;
    actorUserId: number;
    scope: TeammateContextScope;
  }): Promise<TeammateContext | null> {
    const row = await this.database
      .select()
      .from(teammateContext)
      .where(
        and(
          eq(teammateContext.teammate_id, params.teammateId),
          eq(teammateContext.actor_user_id, params.actorUserId),
          eq(teammateContext.scope_type, params.scope.type),
          eq(teammateContext.scope_id, params.scope.id),
        ),
      )
      .get();

    return row ? formatContext(row) : null;
  }

  async getByHomeConversationId(homeConversationId: string): Promise<TeammateContext | null> {
    const row = await this.database
      .select()
      .from(teammateContext)
      .where(eq(teammateContext.home_conversation_id, homeConversationId))
      .get();

    return row ? formatContext(row) : null;
  }

  async listForTeammate(teammateId: string, actorUserId: number): Promise<TeammateContext[]> {
    const rows = await this.database
      .select()
      .from(teammateContext)
      .where(
        and(
          eq(teammateContext.teammate_id, teammateId),
          eq(teammateContext.actor_user_id, actorUserId),
        ),
      )
      .orderBy(desc(teammateContext.updated_at), desc(teammateContext.created_at));

    return rows.map(formatContext);
  }

  async listAllForTeammates(teammateIds: string[]): Promise<TeammateContext[]> {
    const ids = [...new Set(teammateIds)];

    if (ids.length === 0) {
      return [];
    }

    const rows = await this.database
      .select()
      .from(teammateContext)
      .where(inArray(teammateContext.teammate_id, ids))
      .orderBy(asc(teammateContext.created_at));

    return rows.map(formatContext);
  }

  async listForWorkspaceProjects(
    workspaceId: string,
    actorUserId?: number,
  ): Promise<TeammateContext[]> {
    const rows = await this.database
      .select(getTableColumns(teammateContext))
      .from(teammateContext)
      .innerJoin(project, isProjectContext)
      .where(
        and(
          eq(project.workspace_id, workspaceId),
          actorUserId === undefined ? undefined : eq(teammateContext.actor_user_id, actorUserId),
        ),
      )
      .orderBy(asc(teammateContext.created_at));

    return rows.map(formatContext);
  }

  async listForProjectTeammate(projectId: string, teammateId: string): Promise<TeammateContext[]> {
    const rows = await this.database
      .select()
      .from(teammateContext)
      .where(
        and(
          eq(teammateContext.scope_type, "project"),
          eq(teammateContext.scope_id, projectId),
          eq(teammateContext.teammate_id, teammateId),
        ),
      )
      .orderBy(asc(teammateContext.created_at));

    return rows.map(formatContext);
  }

  async updateAutonomyLevel(
    id: string,
    autonomyLevel: TeammateAutonomyLevel,
  ): Promise<TeammateContext | null> {
    await this.database
      .update(teammateContext)
      .set({ autonomy_level: autonomyLevel })
      .where(eq(teammateContext.id, id));

    return this.getById(id);
  }

  async updateStandingApprovals(
    id: string,
    approvals: readonly TeammateStandingApproval[],
  ): Promise<TeammateContext | null> {
    await this.database
      .update(teammateContext)
      .set({ standing_approvals: [...approvals] })
      .where(eq(teammateContext.id, id));

    return this.getById(id);
  }

  async updatePausedUntil(id: string, pausedUntil: string | null): Promise<TeammateContext | null> {
    await this.database
      .update(teammateContext)
      .set({ paused_until: pausedUntil })
      .where(eq(teammateContext.id, id));

    return this.getById(id);
  }

  async updateMonthlyCreditCap(
    id: string,
    monthlyCreditCapMicros: number | null,
  ): Promise<TeammateContext | null> {
    await this.database
      .update(teammateContext)
      .set({ monthly_credit_cap_micros: monthlyCreditCapMicros })
      .where(eq(teammateContext.id, id));

    return this.getById(id);
  }

  async updateApprovalStreaks(
    id: string,
    streaks: readonly TeammateApprovalStreak[],
  ): Promise<void> {
    await this.database
      .update(teammateContext)
      .set({ approval_streaks: [...streaks], updated_at: keepValue(teammateContext.updated_at) })
      .where(eq(teammateContext.id, id));
  }

  async markOwnerSeen(id: string, seenAt: string, staleBefore: string): Promise<void> {
    await this.database
      .update(teammateContext)
      .set({ owner_seen_at: seenAt, updated_at: keepValue(teammateContext.updated_at) })
      .where(
        and(
          eq(teammateContext.id, id),
          or(isNull(teammateContext.owner_seen_at), lt(teammateContext.owner_seen_at, staleBefore)),
        ),
      );
  }

  async updateStatus(
    id: string,
    status: TeammateContext["status"],
  ): Promise<TeammateContext | null> {
    const statements: BatchItem<"sqlite">[] = [];

    if (status !== "active") {
      statements.push(this.pauseRecipes(eq(recipeContextId, id)));
    }

    if (status === "archived") {
      statements.push(
        this.database
          .delete(resourceGrant)
          .where(and(eq(resourceGrant.kind, "connection"), eq(resourceGrant.context_id, id))),
      );
    }

    statements.push(
      this.database.update(teammateContext).set({ status }).where(eq(teammateContext.id, id)),
    );

    await this.executeStatements(statements);

    return this.getById(id);
  }

  async archiveContexts(ids: string[]): Promise<void> {
    const contextIds = [...new Set(ids)];

    if (contextIds.length === 0) {
      return;
    }

    await this.archive(contextIds);
  }

  async archiveForWorkspaceActor(workspaceId: string, actorUserId: number): Promise<void> {
    const contextIds = this.database
      .select({ id: teammateContext.id })
      .from(teammateContext)
      .innerJoin(project, isProjectContext)
      .where(
        and(eq(project.workspace_id, workspaceId), eq(teammateContext.actor_user_id, actorUserId)),
      );

    await this.archive(contextIds);
  }

  private pauseRecipes(condition: SQL) {
    return this.database
      .update(template)
      .set({
        status: "paused",
        configuration: sql`json_set(${template.configuration}, '$.status', 'paused')`,
      })
      .where(and(eq(template.status, "active"), condition));
  }

  private async archive(contextIds: string[] | SQLWrapper): Promise<void> {
    await this.database.batch([
      this.pauseRecipes(sql`${recipeContextId} IN ${contextIds}`),
      this.database
        .delete(resourceGrant)
        .where(
          and(
            eq(resourceGrant.kind, "connection"),
            sql`${resourceGrant.context_id} IN ${contextIds}`,
          ),
        ),
      this.database
        .update(teammateContext)
        .set({ status: "archived" })
        .where(sql`${teammateContext.id} IN ${contextIds}`),
    ]);
  }

  async listConnectionGrants(contextId: string): Promise<TeammateConnectionGrant[]> {
    const rows = await this.database
      .select(teammateConnectionGrantColumns)
      .from(resourceGrant)
      .where(and(eq(resourceGrant.kind, "connection"), eq(resourceGrant.context_id, contextId)))
      .orderBy(asc(resourceGrant.created_at));

    return rows.map(formatGrant);
  }

  async upsertConnectionGrant(params: {
    contextId: string;
    connectionId: string;
    allowedOperations: string[];
    expectedRevision?: number;
  }): Promise<TeammateConnectionGrant | null> {
    const id = `teammate_grant_${generateId()}`;
    const row = await this.database
      .insert(resourceGrant)
      .values({
        kind: "connection",
        id,
        context_id: params.contextId,
        connection_id: params.connectionId,
        allowed_operations: params.allowedOperations,
        revision: 1,
      })
      .onConflictDoUpdate({
        target: [resourceGrant.context_id, resourceGrant.connection_id],
        targetWhere: sql`context_id IS NOT NULL`,
        set: {
          allowed_operations: excluded(resourceGrant.allowed_operations),
          revision: sql`${resourceGrant.revision} + 1`,
        },
        setWhere:
          params.expectedRevision === undefined
            ? undefined
            : eq(resourceGrant.revision, params.expectedRevision),
      })
      .returning(teammateConnectionGrantColumns)
      .get();

    return row ? formatGrant(row) : null;
  }
}

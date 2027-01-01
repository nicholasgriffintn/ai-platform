import type {
  EmploymentPauseReason,
  EmploymentStatus,
  HireProposal,
  WorkWakeRecord,
} from "@ngriffin_uk/polychat-schemas";
import { hasDefinedValue } from "@ngriffin_uk/polychat-utility-core";
import { parseJsonColumn } from "@ngriffin_uk/polychat-utility-server/json";
import { and, asc, eq, gte, inArray } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import {
  type WorkspaceTeammateRow,
  conversationRun,
  project,
  teammateContext,
  workspaceTeammate,
} from "~/infrastructure/database/schema";
import { excluded } from "~/infrastructure/database/sql";
import { publishWorkspaceEvent } from "~/modules/sync/application/conversation-events";

export interface WorkspaceTeammateRecord {
  workspaceId: string;
  teammateId: string;
  title: string;
  reportsToTeammateId: string | null;
  status: EmploymentStatus;
  pausedReason: EmploymentPauseReason | null;
  responsibleUserId: number;
  heartbeatMinutes: number | null;
  lastHeartbeatAt: string | null;
  lastWake: WorkWakeRecord | null;
  monthlyCreditCapMicros: number | null;
  budgetWarnedPeriod: string | null;
  budgetAlertAt: string | null;
  projectIds: string[];
  proposal: HireProposal | null;
  createdAt: string;
}

const INBOX_FIELDS = [
  "title",
  "reportsToTeammateId",
  "status",
  "pausedReason",
  "budgetWarnedPeriod",
  "budgetAlertAt",
  "proposal",
] as const;

function formatRecord(row: WorkspaceTeammateRow): WorkspaceTeammateRecord {
  return {
    workspaceId: row.workspace_id,
    teammateId: row.teammate_id,
    title: row.title,
    reportsToTeammateId: row.reports_to_teammate_id,
    status: row.status,
    pausedReason: row.paused_reason,
    responsibleUserId: row.responsible_user_id,
    heartbeatMinutes: row.heartbeat_minutes,
    lastHeartbeatAt: row.last_heartbeat_at,
    lastWake: parseJsonColumn<WorkWakeRecord | null>(row.last_wake, null),
    monthlyCreditCapMicros: row.monthly_credit_cap_micros,
    budgetWarnedPeriod: row.budget_warned_period,
    budgetAlertAt: row.budget_alert_at,
    projectIds: parseJsonColumn<string[]>(row.project_ids, []),
    proposal: parseJsonColumn<HireProposal | null>(row.proposal, null),
    createdAt: row.created_at,
  };
}

interface CreateWorkspaceTeammateParams {
  workspaceId: string;
  teammateId: string;
  title: string;
  reportsToTeammateId: string | null;
  status: EmploymentStatus;
  responsibleUserId: number;
  heartbeatMinutes: number | null;
  monthlyCreditCapMicros: number | null;
  projectIds: string[];
  proposal: HireProposal | null;
}

export class WorkspaceTeammateRepository extends BaseRepository {
  async listForWorkspace(workspaceId: string): Promise<WorkspaceTeammateRecord[]> {
    const rows = await this.database
      .select()
      .from(workspaceTeammate)
      .where(eq(workspaceTeammate.workspace_id, workspaceId))
      .orderBy(asc(workspaceTeammate.created_at));

    return rows.map(formatRecord);
  }

  async listForWorkspaces(workspaceIds: readonly string[]): Promise<WorkspaceTeammateRecord[]> {
    if (workspaceIds.length === 0) {
      return [];
    }

    const rows = await this.database
      .select()
      .from(workspaceTeammate)
      .where(inArray(workspaceTeammate.workspace_id, workspaceIds));

    return rows.map(formatRecord);
  }

  async get(workspaceId: string, teammateId: string): Promise<WorkspaceTeammateRecord | null> {
    const row = await this.database
      .select()
      .from(workspaceTeammate)
      .where(
        and(
          eq(workspaceTeammate.workspace_id, workspaceId),
          eq(workspaceTeammate.teammate_id, teammateId),
        ),
      )
      .get();

    return row ? formatRecord(row) : null;
  }

  async listAwake(): Promise<WorkspaceTeammateRecord[]> {
    const rows = await this.database
      .select()
      .from(workspaceTeammate)
      .where(inArray(workspaceTeammate.status, ["active", "paused"]));

    return rows.map(formatRecord);
  }

  async create(params: CreateWorkspaceTeammateParams): Promise<WorkspaceTeammateRecord> {
    const row = await this.database
      .insert(workspaceTeammate)
      .values({
        workspace_id: params.workspaceId,
        teammate_id: params.teammateId,
        title: params.title,
        reports_to_teammate_id: params.reportsToTeammateId,
        status: params.status,
        responsible_user_id: params.responsibleUserId,
        heartbeat_minutes: params.heartbeatMinutes,
        monthly_credit_cap_micros: params.monthlyCreditCapMicros,
        project_ids: params.projectIds,
        proposal: params.proposal ?? null,
      })
      .onConflictDoUpdate({
        target: [workspaceTeammate.workspace_id, workspaceTeammate.teammate_id],
        set: {
          title: excluded(workspaceTeammate.title),
          reports_to_teammate_id: excluded(workspaceTeammate.reports_to_teammate_id),
          status: excluded(workspaceTeammate.status),
          heartbeat_minutes: excluded(workspaceTeammate.heartbeat_minutes),
          monthly_credit_cap_micros: excluded(workspaceTeammate.monthly_credit_cap_micros),
          project_ids: excluded(workspaceTeammate.project_ids),
          proposal: excluded(workspaceTeammate.proposal),
        },
      })
      .returning()
      .get();

    if (!row) {
      throw new Error("Failed to record the teammate's place in the workspace");
    }

    await this.publishAttentionChanged(params.workspaceId);

    return formatRecord(row);
  }

  async update(
    workspaceId: string,
    teammateId: string,
    updates: Partial<{
      title: string;
      reportsToTeammateId: string | null;
      status: EmploymentStatus;
      pausedReason: EmploymentPauseReason | null;
      heartbeatMinutes: number | null;
      lastHeartbeatAt: string | null;
      lastWake: WorkWakeRecord | null;
      monthlyCreditCapMicros: number | null;
      budgetWarnedPeriod: string | null;
      budgetAlertAt: string | null;
      projectIds: string[];
      proposal: HireProposal | null;
    }>,
    expected?: { status: EmploymentStatus; pausedReason?: EmploymentPauseReason },
  ): Promise<WorkspaceTeammateRecord | null> {
    if (!hasDefinedValue(updates)) {
      return this.get(workspaceId, teammateId);
    }

    const row = await this.database
      .update(workspaceTeammate)
      .set({
        title: updates.title,
        reports_to_teammate_id: updates.reportsToTeammateId,
        status: updates.status,
        paused_reason: updates.pausedReason,
        heartbeat_minutes: updates.heartbeatMinutes,
        last_heartbeat_at: updates.lastHeartbeatAt,
        last_wake: updates.lastWake,
        monthly_credit_cap_micros: updates.monthlyCreditCapMicros,
        budget_warned_period: updates.budgetWarnedPeriod,
        budget_alert_at: updates.budgetAlertAt,
        project_ids: updates.projectIds,
        proposal: updates.proposal,
      })
      .where(
        and(
          eq(workspaceTeammate.workspace_id, workspaceId),
          eq(workspaceTeammate.teammate_id, teammateId),
          expected ? eq(workspaceTeammate.status, expected.status) : undefined,
          expected?.pausedReason
            ? eq(workspaceTeammate.paused_reason, expected.pausedReason)
            : undefined,
        ),
      )
      .returning()
      .get();

    if (row && INBOX_FIELDS.some((field) => updates[field] !== undefined)) {
      await this.publishAttentionChanged(workspaceId);
    }

    return row ? formatRecord(row) : null;
  }

  async listRecentRuns(
    workspaceId: string,
    since: string,
  ): Promise<
    {
      id: string;
      teammate_id: string;
      status: string;
      trigger: string;
      created_at: string;
      project_id: string | null;
      project_task_id: string | null;
    }[]
  > {
    return this.database
      .select({
        id: conversationRun.id,
        teammate_id: teammateContext.teammate_id,
        status: conversationRun.status,
        trigger: conversationRun.trigger,
        created_at: conversationRun.created_at,
        project_id: conversationRun.project_id,
        project_task_id: conversationRun.project_task_id,
      })
      .from(conversationRun)
      .innerJoin(teammateContext, eq(teammateContext.id, conversationRun.teammate_context_id))
      .innerJoin(project, eq(project.id, conversationRun.project_id))
      .where(and(eq(project.workspace_id, workspaceId), gte(conversationRun.created_at, since)))
      .orderBy(asc(conversationRun.created_at))
      .limit(1000);
  }

  async deleteProposal(workspaceId: string, teammateId: string): Promise<boolean> {
    const row = await this.database
      .delete(workspaceTeammate)
      .where(
        and(
          eq(workspaceTeammate.workspace_id, workspaceId),
          eq(workspaceTeammate.teammate_id, teammateId),
          eq(workspaceTeammate.status, "proposed"),
        ),
      )
      .returning()
      .get();

    if (row) {
      await this.publishAttentionChanged(workspaceId);
    }

    return row !== undefined;
  }

  async delete(workspaceId: string, teammateId: string): Promise<void> {
    await this.database
      .delete(workspaceTeammate)
      .where(
        and(
          eq(workspaceTeammate.workspace_id, workspaceId),
          eq(workspaceTeammate.teammate_id, teammateId),
        ),
      );
    await this.publishAttentionChanged(workspaceId);
  }

  private async publishAttentionChanged(workspaceId: string): Promise<void> {
    await publishWorkspaceEvent({ env: this.env }, workspaceId, "attention.changed", {
      action: "teammate",
    });
  }
}

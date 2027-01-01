import {
  isConversationOwner,
  type Goal,
  type GoalEvidenceEntry,
  type GoalOwner,
  type GoalProgressEntry,
  type GoalSource,
  type GoalStatus,
} from "@ngriffin_uk/polychat-schemas";
import { generateId, hasDefinedValue } from "@ngriffin_uk/polychat-utility-core";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";
import { eq, getTableColumns, and, desc, inArray } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { goal } from "~/infrastructure/database/schema";
import { typedColumn } from "~/infrastructure/database/sql";

const goalColumns = {
  ...getTableColumns(goal),
  progress: typedColumn<GoalRow["progress"]>(goal.progress),
  evidence: typedColumn<GoalRow["evidence"]>(goal.evidence),
};

interface GoalRow {
  id: string;
  conversation_id: string | null;
  sandbox_run_id: string | null;
  user_id: number;
  objective: string;
  status: GoalStatus;
  source: GoalSource;
  iteration_count: number;
  stall_streak: number;
  tokens_spent: number;
  progress: string | null;
  evidence: string | null;
  stopped_reason: string | null;
  created_from_message_id: string | null;
  created_at: string;
  updated_at: string | null;
  completed_at: string | null;
  last_continued_at: string | null;
}

export interface CreateGoalParams {
  owner: GoalOwner;
  userId: number;
  objective: string;
  source: GoalSource;
  createdFromMessageId?: string;
}

export interface UpdateGoalParams {
  status?: GoalStatus;
  objective?: string;
  iterationCount?: number;
  stallStreak?: number;
  tokensSpent?: number;
  progress?: GoalProgressEntry[];
  evidence?: GoalEvidenceEntry[];
  stoppedReason?: string | null;
  completedAt?: string | null;
  lastContinuedAt?: string | null;
}

export interface UpdateGoalOptions {
  expectedStatus?: GoalStatus;
}

function formatGoal(row: GoalRow): Goal {
  return {
    id: row.id,
    conversation_id: row.conversation_id,
    sandbox_run_id: row.sandbox_run_id,
    user_id: row.user_id,
    objective: row.objective,
    status: row.status,
    source: row.source,
    iteration_count: row.iteration_count,
    stall_streak: row.stall_streak,
    tokens_spent: row.tokens_spent,
    progress: row.progress ? (safeParseJson<GoalProgressEntry[]>(row.progress) ?? []) : [],
    evidence: row.evidence ? safeParseJson<GoalEvidenceEntry[]>(row.evidence) : null,
    stopped_reason: row.stopped_reason,
    created_at: row.created_at,
    updated_at: row.updated_at,
    completed_at: row.completed_at,
    last_continued_at: row.last_continued_at,
  };
}

function isOwnedBy(owner: GoalOwner) {
  return isConversationOwner(owner)
    ? eq(goal.conversation_id, owner.conversationId)
    : eq(goal.sandbox_run_id, owner.sandboxRunId);
}

export class GoalRepository extends BaseRepository {
  async getActiveGoal(owner: GoalOwner): Promise<Goal | null> {
    const row = await this.database
      .select(goalColumns)
      .from(goal)
      .where(and(isOwnedBy(owner), inArray(goal.status, ["active", "paused"])))
      .orderBy(desc(goal.created_at))
      .limit(1)
      .get();

    return row ? formatGoal(row) : null;
  }

  async getGoalById(id: string): Promise<Goal | null> {
    const row = await this.database.select(goalColumns).from(goal).where(eq(goal.id, id)).get();

    return row ? formatGoal(row) : null;
  }

  async listGoals(owner: GoalOwner, limit = 20): Promise<Goal[]> {
    const rows = await this.database
      .select(goalColumns)
      .from(goal)
      .where(isOwnedBy(owner))
      .orderBy(desc(goal.created_at))
      .limit(limit);

    return rows.map(formatGoal);
  }

  async createGoal(params: CreateGoalParams): Promise<Goal> {
    const id = generateId();
    const conversationId = isConversationOwner(params.owner) ? params.owner.conversationId : null;
    const sandboxRunId = isConversationOwner(params.owner) ? null : params.owner.sandboxRunId;

    const row = await this.database
      .insert(goal)
      .values({
        id,
        conversation_id: conversationId,
        sandbox_run_id: sandboxRunId,
        user_id: params.userId,
        objective: params.objective,
        status: "active",
        source: params.source,
        progress: [],
        created_from_message_id: params.createdFromMessageId ?? null,
      })
      .returning(goalColumns)
      .get();

    return formatGoal(this.requireWrittenRow(row));
  }

  async updateGoal(
    id: string,
    updates: UpdateGoalParams,
    options: UpdateGoalOptions = {},
  ): Promise<Goal | null> {
    const changes = {
      status: updates.status,
      objective: updates.objective,
      iteration_count: updates.iterationCount,
      stall_streak: updates.stallStreak,
      tokens_spent: updates.tokensSpent,
      progress: updates.progress,
      evidence: updates.evidence,
      stopped_reason: updates.stoppedReason,
      completed_at: updates.completedAt,
      last_continued_at: updates.lastContinuedAt,
    };

    if (!hasDefinedValue(changes)) {
      return this.getGoalById(id);
    }

    const row = await this.database
      .update(goal)
      .set(changes)
      .where(
        and(
          eq(goal.id, id),
          options.expectedStatus === undefined
            ? undefined
            : eq(goal.status, options.expectedStatus),
        ),
      )
      .returning(goalColumns)
      .get();

    return row ? formatGoal(row) : null;
  }
}

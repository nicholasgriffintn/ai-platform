import type { RoutineKind, RunVerificationStatus } from "@ngriffin_uk/polychat-schemas";
import { and, count, desc, eq, gte, max, ne, sql } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { routineOutcome } from "~/infrastructure/database/schema";
import { excluded } from "~/infrastructure/database/sql";

export type RoutineOutcomeStatus = RunVerificationStatus | "pending";

export interface RoutineOutcomeSummaryRow {
  routine_id: string;
  routine_kind: RoutineKind;
  runs: number;
  verified: number;
  unverified: number;
  failed: number;
  false_completions: number;
  last_status: RunVerificationStatus;
  last_run_at: string;
}

function countStatus(status: RunVerificationStatus) {
  return sql<number>`SUM(${eq(routineOutcome.status, status)})`;
}

export class RoutineOutcomeRepository extends BaseRepository {
  public async record(input: {
    id: string;
    userId: number;
    projectId: string | null;
    kind: RoutineKind;
    routineId: string;
    runId: string | null;
    status: RoutineOutcomeStatus;
    occurredAt: string;
  }): Promise<void> {
    await this.database
      .insert(routineOutcome)
      .values({
        id: input.id,
        user_id: input.userId,
        project_id: input.projectId,
        routine_kind: input.kind,
        routine_id: input.routineId,
        run_id: input.runId,
        status: input.status,
        occurred_at: input.occurredAt,
      })
      .onConflictDoUpdate({
        target: routineOutcome.id,
        set: {
          run_id: excluded(routineOutcome.run_id),
          status: excluded(routineOutcome.status),
          occurred_at: excluded(routineOutcome.occurred_at),
        },
      });
  }

  public async settle(input: {
    id: string;
    runId: string | null;
    status: RunVerificationStatus;
    occurredAt: string;
  }): Promise<void> {
    await this.database
      .update(routineOutcome)
      .set({ run_id: input.runId, status: input.status, occurred_at: input.occurredAt })
      .where(eq(routineOutcome.id, input.id));
  }

  public async markFalseCompletion(id: string): Promise<void> {
    await this.database
      .update(routineOutcome)
      .set({ false_completion: true })
      .where(and(eq(routineOutcome.id, id), eq(routineOutcome.status, "verified")));
  }

  public async summarise(userId: number, since: string): Promise<RoutineOutcomeSummaryRow[]> {
    return this.database
      .select({
        routine_id: routineOutcome.routine_id,
        routine_kind: routineOutcome.routine_kind,
        runs: count(),
        verified: countStatus("verified"),
        unverified: countStatus("unverified"),
        failed: countStatus("failed"),
        false_completions: sql<number>`SUM(${routineOutcome.false_completion})`,
        last_status: sql<RunVerificationStatus>`${routineOutcome.status}`,
        last_run_at: sql<string>`MAX(${routineOutcome.occurred_at})`,
      })
      .from(routineOutcome)
      .where(
        and(
          eq(routineOutcome.user_id, userId),
          gte(routineOutcome.occurred_at, since),
          ne(routineOutcome.status, "pending"),
        ),
      )
      .groupBy(routineOutcome.routine_id, routineOutcome.routine_kind)
      .orderBy(desc(max(routineOutcome.occurred_at)));
  }
}

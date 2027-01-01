import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { and, count, desc, eq, inArray, sql } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { type TeammateFeedbackRow, userResourceState } from "~/infrastructure/database/schema";
import { excluded, keepValue, requiredColumn } from "~/infrastructure/database/sql";

export interface TeammateScorecard {
  teammateId: string;
  good: number;
  bad: number;
}

export class TeammateFeedbackRepository extends BaseRepository {
  public async record(input: {
    teammateId: string;
    userId: number;
    conversationId: string | null;
    verdict: "good" | "bad";
    note?: string | null;
  }): Promise<void> {
    await this.database
      .insert(userResourceState)
      .values({
        resource_type: "teammate_feedback",
        id: generateId(),
        teammate_id: input.teammateId,
        user_id: input.userId,
        feedback_conversation_id: input.conversationId,
        verdict: input.verdict,
        note: input.note ?? null,
      })
      .onConflictDoUpdate({
        target: [
          userResourceState.user_id,
          userResourceState.teammate_id,
          userResourceState.feedback_conversation_id,
        ],
        targetWhere: sql`resource_type = 'teammate_feedback'`,
        set: {
          verdict: excluded(userResourceState.verdict),
          note: excluded(userResourceState.note),
          updated_at: keepValue(userResourceState.updated_at),
        },
      });
  }

  public async scorecardsFor(teammateIds: string[]): Promise<Map<string, TeammateScorecard>> {
    const unique = [...new Set(teammateIds)];

    if (unique.length === 0) {
      return new Map();
    }

    const rows = await this.database
      .select({
        teammate_id: requiredColumn(userResourceState.teammate_id),
        verdict: userResourceState.verdict,
        total: count(),
      })
      .from(userResourceState)
      .where(
        and(
          eq(userResourceState.resource_type, "teammate_feedback"),
          inArray(userResourceState.teammate_id, unique),
        ),
      )
      .groupBy(userResourceState.teammate_id, userResourceState.verdict);
    const scorecards = new Map<string, TeammateScorecard>();

    for (const row of rows) {
      const existing = scorecards.get(row.teammate_id) ?? {
        teammateId: row.teammate_id,
        good: 0,
        bad: 0,
      };

      if (row.verdict === "good") {
        existing.good += row.total;
      } else {
        existing.bad += row.total;
      }

      scorecards.set(row.teammate_id, existing);
    }

    return scorecards;
  }

  public async listForTeammate(teammateId: string): Promise<TeammateFeedbackRow[]> {
    return this.database
      .select({
        id: userResourceState.id,
        teammate_id: requiredColumn(userResourceState.teammate_id),
        user_id: userResourceState.user_id,
        conversation_id: userResourceState.feedback_conversation_id,
        verdict: requiredColumn(userResourceState.verdict),
        note: userResourceState.note,
        created_at: requiredColumn(userResourceState.created_at),
      })
      .from(userResourceState)
      .where(
        and(
          eq(userResourceState.resource_type, "teammate_feedback"),
          eq(userResourceState.teammate_id, teammateId),
        ),
      )
      .orderBy(desc(userResourceState.created_at))
      .limit(50);
  }
}

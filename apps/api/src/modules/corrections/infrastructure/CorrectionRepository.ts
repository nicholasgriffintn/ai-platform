import type { Correction, CorrectionPlacement } from "@ngriffin_uk/polychat-schemas";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { type CorrectionRow, correction } from "~/infrastructure/database/schema";

function formatCorrection(row: CorrectionRow): Correction {
  return {
    id: row.id,
    pattern: row.pattern,
    quote: row.quote,
    placement: row.placement,
    placementRef: row.placement_ref,
    recurrences: row.recurrences,
    status: row.status,
    createdAt: row.created_at,
    lastRecurredAt: row.last_recurred_at,
  };
}

export class CorrectionRepository extends BaseRepository {
  public async create(input: {
    id: string;
    userId: number;
    teammateContextId: string | null;
    conversationId: string;
    pattern: string;
    quote: string;
    placement: CorrectionPlacement;
    placementRef: string | null;
  }): Promise<void> {
    await this.database.insert(correction).values({
      id: input.id,
      user_id: input.userId,
      teammate_context_id: input.teammateContextId,
      conversation_id: input.conversationId,
      pattern: input.pattern,
      quote: input.quote,
      placement: input.placement,
      placement_ref: input.placementRef,
    });
  }

  public async listActive(userId: number, limit: number): Promise<Correction[]> {
    const rows = await this.database
      .select()
      .from(correction)
      .where(and(eq(correction.user_id, userId), eq(correction.status, "active")))
      .orderBy(
        desc(sql`COALESCE(${correction.last_recurred_at}, ${correction.created_at})`),
        desc(correction.id),
      )
      .limit(limit);

    return rows.map(formatCorrection);
  }

  public async listActiveForTeammateContext(
    userId: number,
    teammateContextId: string | null,
    limit: number,
  ): Promise<Correction[]> {
    const rows = await this.database
      .select()
      .from(correction)
      .where(
        and(
          eq(correction.user_id, userId),
          eq(correction.status, "active"),
          or(
            isNull(correction.teammate_context_id),
            teammateContextId === null
              ? undefined
              : eq(correction.teammate_context_id, teammateContextId),
          ),
        ),
      )
      .orderBy(
        desc(correction.recurrences),
        desc(sql`COALESCE(${correction.last_recurred_at}, ${correction.created_at})`),
        desc(correction.id),
      )
      .limit(limit);

    return rows.map(formatCorrection);
  }

  public async listActiveByPlacementRefs(
    userId: number,
    placementRefs: readonly string[],
  ): Promise<Correction[]> {
    if (placementRefs.length === 0) {
      return [];
    }

    const rows = await this.database
      .select()
      .from(correction)
      .where(
        and(
          eq(correction.user_id, userId),
          eq(correction.status, "active"),
          inArray(correction.placement_ref, placementRefs),
        ),
      );

    return rows.map(formatCorrection);
  }

  public async recordRecurrence(params: {
    userId: number;
    id: string;
    placement: CorrectionPlacement;
    placementRef: string | null;
    recurredAt: string;
  }): Promise<void> {
    await this.database
      .update(correction)
      .set({
        recurrences: sql`${correction.recurrences} + 1`,
        last_recurred_at: params.recurredAt,
        placement: params.placement,
        placement_ref: params.placementRef,
      })
      .where(
        and(
          eq(correction.id, params.id),
          eq(correction.user_id, params.userId),
          eq(correction.status, "active"),
        ),
      );
  }

  public async dismiss(userId: number, id: string): Promise<boolean> {
    const result = await this.database
      .update(correction)
      .set({ status: "dismissed" })
      .where(
        and(eq(correction.id, id), eq(correction.user_id, userId), eq(correction.status, "active")),
      );

    return (result.meta?.changes ?? 0) > 0;
  }
}

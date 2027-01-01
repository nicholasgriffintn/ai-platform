import type { UsageReservationKind, UsageReservationStatus } from "@ngriffin_uk/polychat-schemas";
import { and, asc, eq, exists, inArray, isNotNull, lte, sql } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { usageBalance, usageReservation } from "~/infrastructure/database/schema";
import { excluded } from "~/infrastructure/database/sql";
import type { IEnv } from "~/types";

import { usageBalanceId } from "./UsageBalanceRepository";

export interface UsageReservationRow {
  id: string;
  user_id: number;
  period: string;
  kind: UsageReservationKind;
  ref_id: string;
  credit_micros: number;
  status: UsageReservationStatus;
  expires_at: string | null;
  created_at: string;
  updated_at: string | null;
}

export interface CreateUsageReservationParams {
  id: string;
  userId: number;
  period: string;
  kind: UsageReservationKind;
  refId: string;
  creditMicros: number;
  expiresAt?: string | null;
}

export class UsageReservationRepository extends BaseRepository<Pick<IEnv, "DB">> {
  async createUserReservationWithBalance(
    params: CreateUsageReservationParams & {
      planId: string | null;
      includedCreditMicros: number;
      graceCreditMicros: number;
    },
  ): Promise<boolean> {
    const results = await this.database.batch([
      this.database
        .insert(usageBalance)
        .values({
          id: usageBalanceId(params.userId, params.period),
          user_id: params.userId,
          period: params.period,
          plan_id: params.planId,
          included_credit_micros: params.includedCreditMicros,
          grace_credit_micros: params.graceCreditMicros,
        })
        .onConflictDoNothing({ target: [usageBalance.user_id, usageBalance.period] }),
      this.database
        .insert(usageReservation)
        .values({
          id: params.id,
          user_id: params.userId,
          period: params.period,
          kind: params.kind,
          ref_id: params.refId,
          credit_micros: params.creditMicros,
          status: "held",
          expires_at: params.expiresAt ?? null,
        })
        .onConflictDoUpdate({
          target: [usageReservation.kind, usageReservation.ref_id],
          set: {
            id: excluded(usageReservation.id),
            period: excluded(usageReservation.period),
            credit_micros: excluded(usageReservation.credit_micros),
            status: "held",
            expires_at: excluded(usageReservation.expires_at),
          },
          setWhere: and(
            inArray(usageReservation.status, ["settled", "released"]),
            eq(usageReservation.user_id, excluded(usageReservation.user_id)),
          ),
        }),
      this.database
        .update(usageBalance)
        .set({
          reserved_credit_micros: sql`${usageBalance.reserved_credit_micros} + ${params.creditMicros}`,
        })
        .where(
          and(
            eq(usageBalance.user_id, params.userId),
            eq(usageBalance.period, params.period),
            sql`changes() > 0`,
            exists(
              this.database
                .select({ found: sql`1` })
                .from(usageReservation)
                .where(
                  and(eq(usageReservation.id, params.id), eq(usageReservation.status, "held")),
                ),
            ),
          ),
        ),
    ]);

    return results[1].meta.changes > 0;
  }

  async createReservation(params: CreateUsageReservationParams): Promise<boolean> {
    const result = await this.database
      .insert(usageReservation)
      .values({
        id: params.id,
        user_id: params.userId,
        period: params.period,
        kind: params.kind,
        ref_id: params.refId,
        credit_micros: params.creditMicros,
        status: "held",
        expires_at: params.expiresAt ?? null,
      })
      .onConflictDoNothing({ target: [usageReservation.kind, usageReservation.ref_id] });

    return (result.meta?.changes ?? 0) > 0;
  }

  async finishUserReservationWithBalance(
    kind: UsageReservationKind,
    refId: string,
    outcome: Extract<UsageReservationStatus, "settled" | "released">,
    expectedReservationId?: string,
  ): Promise<UsageReservationRow | null> {
    const results = await this.database.batch([
      this.database
        .update(usageReservation)
        .set({ status: "releasing" })
        .where(
          and(
            eq(usageReservation.kind, kind),
            eq(usageReservation.ref_id, refId),
            eq(usageReservation.status, "held"),
            expectedReservationId === undefined
              ? undefined
              : eq(usageReservation.id, expectedReservationId),
          ),
        ),
      this.database
        .update(usageBalance)
        .set({
          reserved_credit_micros: sql`MAX(0, ${usageBalance.reserved_credit_micros} - COALESCE(${this.database
            .select({ credit_micros: usageReservation.credit_micros })
            .from(usageReservation)
            .where(
              and(
                eq(usageReservation.kind, kind),
                eq(usageReservation.ref_id, refId),
                eq(usageReservation.status, "releasing"),
              ),
            )}, 0))`,
        })
        .where(
          and(
            eq(
              usageBalance.user_id,
              this.database
                .select({ user_id: usageReservation.user_id })
                .from(usageReservation)
                .where(
                  and(
                    eq(usageReservation.kind, kind),
                    eq(usageReservation.ref_id, refId),
                    eq(usageReservation.status, "releasing"),
                  ),
                ),
            ),
            eq(
              usageBalance.period,
              this.database
                .select({ period: usageReservation.period })
                .from(usageReservation)
                .where(
                  and(
                    eq(usageReservation.kind, kind),
                    eq(usageReservation.ref_id, refId),
                    eq(usageReservation.status, "releasing"),
                  ),
                ),
            ),
          ),
        ),
      this.database
        .update(usageReservation)
        .set({ status: outcome })
        .where(
          and(
            eq(usageReservation.kind, kind),
            eq(usageReservation.ref_id, refId),
            eq(usageReservation.status, "releasing"),
          ),
        )
        .returning(),
    ]);

    return results[2][0] ?? null;
  }

  async getReservation(
    kind: UsageReservationKind,
    refId: string,
  ): Promise<UsageReservationRow | null> {
    return (
      (await this.database
        .select()
        .from(usageReservation)
        .where(and(eq(usageReservation.kind, kind), eq(usageReservation.ref_id, refId)))
        .get()) ?? null
    );
  }

  async listReservations(kind: UsageReservationKind, refIds: readonly string[]) {
    if (refIds.length === 0) {
      return [];
    }

    return this.database
      .select()
      .from(usageReservation)
      .where(and(eq(usageReservation.kind, kind), inArray(usageReservation.ref_id, refIds)));
  }

  async listExpiredHeldReservations(
    kind: UsageReservationKind,
    before: string,
    limit: number,
  ): Promise<UsageReservationRow[]> {
    return this.database
      .select()
      .from(usageReservation)
      .where(
        and(
          eq(usageReservation.kind, kind),
          eq(usageReservation.status, "held"),
          isNotNull(usageReservation.expires_at),
          lte(usageReservation.expires_at, before),
        ),
      )
      .orderBy(asc(usageReservation.expires_at))
      .limit(limit);
  }

  async transitionHeldReservation(
    kind: UsageReservationKind,
    refId: string,
    status: Extract<UsageReservationStatus, "settled" | "released">,
  ): Promise<boolean> {
    const result = await this.database
      .update(usageReservation)
      .set({ status: status })
      .where(
        and(
          eq(usageReservation.kind, kind),
          eq(usageReservation.ref_id, refId),
          eq(usageReservation.status, "held"),
        ),
      );

    return (result.meta?.changes ?? 0) > 0;
  }
}

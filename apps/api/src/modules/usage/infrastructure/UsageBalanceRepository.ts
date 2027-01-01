import { hasDefinedValue } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { and, eq, getTableColumns, gt, isNotNull, sql, type SQL } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { plans, usageBalance, user } from "~/infrastructure/database/schema";
import { requiredColumn, typedColumn } from "~/infrastructure/database/sql";

const usageBalanceColumns = {
  ...getTableColumns(usageBalance),
  overage_enabled: typedColumn<UsageBalanceRow["overage_enabled"]>(usageBalance.overage_enabled),
};

export const ADDITIVE_BALANCE_COLUMNS = [
  "included_credit_micros",
  "grace_credit_micros",
  "spent_credit_micros",
  "reserved_credit_micros",
  "overrun_credit_micros",
  "overage_credit_micros",
] as const;

export type AdditiveBalanceColumn = (typeof ADDITIVE_BALANCE_COLUMNS)[number];

export type BalanceDeltas = Partial<Record<AdditiveBalanceColumn, number>>;

export interface UsageBalanceRow {
  id: string;
  user_id: number;
  period: string;
  plan_id: string | null;
  included_credit_micros: number;
  grace_credit_micros: number;
  spent_credit_micros: number;
  reserved_credit_micros: number;
  overrun_credit_micros: number;
  overage_credit_micros: number;
  stripe_synced_overage_credit_micros: number;
  overage_enabled: number;
  last_event_at: string | null;
  created_at: string;
  updated_at: string | null;
}

export interface OverageSyncCandidateRow {
  user_id: number;
  period: string;
  overage_credit_micros: number;
  stripe_synced_overage_credit_micros: number;
  stripe_customer_id: string;
  stripe_meter_id: string | null;
}

export interface PlanEntitlementParams {
  userId: number;
  period: string;
  planId: string;
  includedCreditMicros: number;
  graceCreditMicros: number;
}

export interface EnsureBalanceParams {
  userId: number;
  period: string;
  planId?: string | null;
  includedCreditMicros?: number;
  graceCreditMicros?: number;
}

export interface ApplyBalanceDeltasParams extends EnsureBalanceParams {
  deltas: BalanceDeltas;
  lastEventAt?: string;
}

export function usageBalanceId(userId: number, period: string): string {
  return `${userId}:${period}`;
}

export class UsageBalanceRepository extends BaseRepository {
  async ensureBalance(params: EnsureBalanceParams): Promise<void> {
    await this.database
      .insert(usageBalance)
      .values({
        id: usageBalanceId(params.userId, params.period),
        user_id: params.userId,
        period: params.period,
        plan_id: params.planId ?? null,
        included_credit_micros: params.includedCreditMicros ?? 0,
        grace_credit_micros: params.graceCreditMicros ?? 0,
      })
      .onConflictDoNothing({ target: [usageBalance.user_id, usageBalance.period] });
  }

  async applyDeltas(params: ApplyBalanceDeltasParams): Promise<void> {
    const changes: Partial<Record<AdditiveBalanceColumn | "last_event_at", SQL>> = {};

    for (const name of ADDITIVE_BALANCE_COLUMNS) {
      const delta = params.deltas[name];

      if (delta === undefined || delta === 0) {
        continue;
      }

      if (!Number.isFinite(delta)) {
        throw new AssistantError(
          `Non-finite usage balance delta for ${name}`,
          ErrorType.PARAMS_ERROR,
        );
      }

      const total = sql`${usageBalance[name]} + ${Math.round(delta)}`;

      changes[name] = delta < 0 ? sql`MAX(0, ${total})` : total;
    }

    if (params.lastEventAt) {
      changes.last_event_at = sql`MAX(COALESCE(${usageBalance.last_event_at}, ''), ${params.lastEventAt})`;
    }

    if (!hasDefinedValue(changes)) {
      return;
    }

    await this.ensureBalance(params);

    await this.database
      .update(usageBalance)
      .set(changes)
      .where(and(eq(usageBalance.user_id, params.userId), eq(usageBalance.period, params.period)));
  }

  async getBalance(userId: number, period: string): Promise<UsageBalanceRow | null> {
    return (
      (await this.database
        .select(usageBalanceColumns)
        .from(usageBalance)
        .where(and(eq(usageBalance.user_id, userId), eq(usageBalance.period, period)))
        .get()) ?? null
    );
  }

  async setOverageEnabled(userId: number, period: string, enabled: boolean): Promise<void> {
    await this.database
      .update(usageBalance)
      .set({ overage_enabled: enabled })
      .where(and(eq(usageBalance.user_id, userId), eq(usageBalance.period, period)));
  }

  async listOverageSyncCandidates(period: string): Promise<OverageSyncCandidateRow[]> {
    return this.database
      .select({
        user_id: usageBalance.user_id,
        period: usageBalance.period,
        overage_credit_micros: usageBalance.overage_credit_micros,
        stripe_synced_overage_credit_micros: usageBalance.stripe_synced_overage_credit_micros,
        stripe_customer_id: requiredColumn(user.stripe_customer_id),
        stripe_meter_id: plans.stripe_meter_id,
      })
      .from(usageBalance)
      .innerJoin(user, eq(user.id, usageBalance.user_id))
      .leftJoin(plans, eq(plans.id, sql`COALESCE(${usageBalance.plan_id}, ${user.plan_id})`))
      .where(
        and(
          eq(usageBalance.period, period),
          eq(usageBalance.overage_enabled, true),
          gt(usageBalance.overage_credit_micros, usageBalance.stripe_synced_overage_credit_micros),
          isNotNull(user.stripe_customer_id),
        ),
      );
  }

  async recordStripeSyncedOverage(
    userId: number,
    period: string,
    deltaMicros: number,
  ): Promise<void> {
    if (!Number.isFinite(deltaMicros) || deltaMicros === 0) {
      return;
    }

    await this.database
      .update(usageBalance)
      .set({
        stripe_synced_overage_credit_micros: sql`${usageBalance.stripe_synced_overage_credit_micros} + ${Math.round(deltaMicros)}`,
      })
      .where(and(eq(usageBalance.user_id, userId), eq(usageBalance.period, period)));
  }

  async setPlanEntitlement(params: PlanEntitlementParams): Promise<void> {
    if (
      !Number.isFinite(params.includedCreditMicros) ||
      !Number.isFinite(params.graceCreditMicros)
    ) {
      throw new AssistantError("Non-finite plan entitlement credits", ErrorType.PARAMS_ERROR);
    }

    await this.ensureBalance({
      userId: params.userId,
      period: params.period,
      planId: params.planId,
    });

    await this.database
      .update(usageBalance)
      .set({
        plan_id: params.planId,
        included_credit_micros: Math.round(params.includedCreditMicros),
        grace_credit_micros: Math.round(params.graceCreditMicros),
      })
      .where(and(eq(usageBalance.user_id, params.userId), eq(usageBalance.period, params.period)));
  }
}

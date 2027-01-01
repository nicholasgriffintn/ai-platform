import { hasDefinedValue } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { eq } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { type PlanRecord, plans } from "~/infrastructure/database/schema";

export const PLAN_CREDIT_COLUMNS = [
  "included_credits",
  "grace_credits",
  "stripe_meter_id",
  "overage_price_id",
] as const;

export type PlanCreditColumn = (typeof PLAN_CREDIT_COLUMNS)[number];

export type PlanCreditFields = Partial<Pick<PlanRecord, PlanCreditColumn>>;

export class PlanRepository extends BaseRepository {
  public async getAllPlans(): Promise<PlanRecord[]> {
    return this.database.select().from(plans);
  }

  public async getPlanById(planId: string): Promise<PlanRecord | null> {
    return (await this.database.select().from(plans).where(eq(plans.id, planId)).get()) ?? null;
  }

  public async getPlanByStripePriceId(stripePriceId: string): Promise<PlanRecord | null> {
    return (
      (await this.database
        .select()
        .from(plans)
        .where(eq(plans.stripe_price_id, stripePriceId))
        .get()) ?? null
    );
  }

  public async updatePlanCredits(planId: string, fields: PlanCreditFields): Promise<boolean> {
    if (!hasDefinedValue(fields)) {
      throw new AssistantError("No plan credit fields to update", ErrorType.PARAMS_ERROR);
    }

    const result = await this.database.update(plans).set(fields).where(eq(plans.id, planId));

    return result.meta.changes > 0;
  }
}

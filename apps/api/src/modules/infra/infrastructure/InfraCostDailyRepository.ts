import { eq } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { infraCostDaily } from "~/infrastructure/database/schema";
import { excluded } from "~/infrastructure/database/sql";

export interface InfraCostDailyUpsert {
  day: string;
  resource: string;
  unit: string;
  quantity: number;
  costMicros: number;
  attributedCostMicros: number;
  source?: string;
}

export interface InfraCostDailyRecord {
  id: string;
  day: string;
  resource: string;
  unit: string;
  quantity: number;
  cost_micros: number;
  attributed_cost_micros: number;
  source: string;
}

export function infraCostDailyId(day: string, resource: string, unit: string): string {
  return `${day}:${resource}:${unit}`;
}

export class InfraCostDailyRepository extends BaseRepository {
  async upsertDay(entry: InfraCostDailyUpsert): Promise<void> {
    await this.database
      .insert(infraCostDaily)
      .values({
        id: infraCostDailyId(entry.day, entry.resource, entry.unit),
        day: entry.day,
        resource: entry.resource,
        unit: entry.unit,
        quantity: entry.quantity,
        cost_micros: Math.round(entry.costMicros),
        attributed_cost_micros: Math.round(entry.attributedCostMicros),
        source: entry.source ?? "graphql",
      })
      .onConflictDoUpdate({
        target: infraCostDaily.id,
        set: {
          quantity: excluded(infraCostDaily.quantity),
          cost_micros: excluded(infraCostDaily.cost_micros),
          attributed_cost_micros: excluded(infraCostDaily.attributed_cost_micros),
          source: excluded(infraCostDaily.source),
        },
      });
  }

  async listDay(day: string): Promise<InfraCostDailyRecord[]> {
    return this.database
      .select()
      .from(infraCostDaily)
      .where(eq(infraCostDaily.day, day))
      .orderBy(infraCostDaily.resource, infraCostDaily.unit);
  }
}

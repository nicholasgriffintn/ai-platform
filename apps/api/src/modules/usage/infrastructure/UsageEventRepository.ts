import type {
  RunChargeGroup,
  RunChargeState,
  UsageBalanceSeed,
  UsageEventRecord,
} from "@ngriffin_uk/polychat-ai-billing";
import type {
  ComputeSite,
  UsageEventReason,
  UsageSource,
  UsageUnit,
} from "@ngriffin_uk/polychat-schemas";
import {
  and,
  asc,
  eq,
  gt,
  gte,
  inArray,
  lte,
  notExists,
  sql,
  type SQL,
  count,
  desc,
  exists,
  isNotNull,
  isNull,
  or,
} from "drizzle-orm";
import type { SQLiteRaw } from "drizzle-orm/sqlite-core/query-builders/raw";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import type { DatabaseClient } from "~/infrastructure/database/client";
import {
  conversationRun,
  usageBalance,
  usageEvent,
  activityRecord,
  project,
  teammateContext,
} from "~/infrastructure/database/schema";
import { requiredColumn, precedes } from "~/infrastructure/database/sql";

export interface UsageEventRecordRow {
  id: string;
  occurred_at: string;
  period: string;
  source: UsageSource;
  vendor: string;
  resource: string;
  unit: UsageUnit;
  quantity: number;
  cost_micros: number;
  credit_micros: number;
  billable: boolean;
  byok: boolean;
  estimated: boolean;
  vendor_units: number | null;
  reason: UsageEventReason | null;
  site: ComputeSite | null;
  conversation_id: string | null;
  project_id: string | null;
  workspace_id: string | null;
}

export interface UsageEventGroupRow {
  key: string;
  cost_micros: number;
  credit_micros: number;
  event_count: number;
}

export interface ChatRunUsageEventSummaryRow {
  run_id: string;
  run_attempt: number | null;
  source: UsageSource;
  event_count: number;
  cost_micros: number;
  credit_micros: number;
  estimated_price_event_count: number;
  input_tokens: number;
  refunded_credit_micros: number;
  absorbed_credit_micros: number;
}

export interface RunSpendSummaryRow {
  credit_micros: number;
  cost_micros: number;
  run_count: number;
}

export interface ListUsageEventsParams {
  userId: number;
  period: string;
  limit: number;
  after?: string | null;
  source?: UsageSource | null;
}

const INSERT_COLUMNS = [
  "id",
  "idempotency_key",
  "user_id",
  "workspace_id",
  "project_id",
  "conversation_id",
  "message_id",
  "activity_id",
  "completion_id",
  "run_id",
  "run_attempt",
  "occurred_at",
  "period",
  "source",
  "vendor",
  "resource",
  "unit",
  "quantity",
  "rate_version",
  "unit_cost_micros",
  "cost_micros",
  "credit_micros",
  "billable",
  "byok",
  "estimated",
  "vendor_units",
  "reason",
  "site",
  "raw",
] as const;

const recordColumns = {
  id: usageEvent.id,
  occurred_at: usageEvent.occurred_at,
  period: usageEvent.period,
  source: usageEvent.source,
  vendor: usageEvent.vendor,
  resource: usageEvent.resource,
  unit: usageEvent.unit,
  quantity: usageEvent.quantity,
  cost_micros: usageEvent.cost_micros,
  credit_micros: usageEvent.credit_micros,
  billable: usageEvent.billable,
  byok: usageEvent.byok,
  estimated: usageEvent.estimated,
  vendor_units: usageEvent.vendor_units,
  reason: usageEvent.reason,
  site: usageEvent.site,
  conversation_id: usageEvent.conversation_id,
  project_id: usageEvent.project_id,
  workspace_id: usageEvent.workspace_id,
};

const totalCostMicros = sql<number>`COALESCE(SUM(${usageEvent.cost_micros}), 0)`;
const totalCreditMicros = sql<number>`COALESCE(SUM(${usageEvent.credit_micros}), 0)`;
const distinctRunCount = sql<number>`COUNT(DISTINCT ${usageEvent.run_id})`;

const creditsEnforced = gt(usageBalance.included_credit_micros, 0);
const creditCeiling = sql`(${usageBalance.included_credit_micros} + ${usageBalance.grace_credit_micros})`;

function whenOverageIs(enabled: boolean, creditMicros: SQL): SQL {
  return sql`CASE WHEN ${creditsEnforced} AND ${eq(usageBalance.overage_enabled, enabled)}
    THEN ${creditMicros} ELSE 0 END`;
}

function spendPastCeiling(creditMicros: number) {
  return sql`MAX(0,
    ${usageBalance.spent_credit_micros} + ${creditMicros} - MAX(${usageBalance.spent_credit_micros},
    ${creditCeiling}))`;
}

function eventNotRecorded(database: DatabaseClient, idempotencyKey: string) {
  return notExists(
    database
      .select({ found: sql`1` })
      .from(usageEvent)
      .where(eq(usageEvent.idempotency_key, idempotencyKey)),
  );
}

function spendReturnedFromPastCeiling(creditMicros: number) {
  return sql`MIN(${creditMicros}, MAX(0, ${usageBalance.spent_credit_micros} - ${creditCeiling}))`;
}

function runChargeUnchanged(database: DatabaseClient, runId: string, chargedCreditMicros: number) {
  return sql`${database
    .select({ charged: totalCreditMicros })
    .from(usageEvent)
    .where(
      and(eq(usageEvent.run_id, runId), eq(usageEvent.billable, true)),
    )} = ${chargedCreditMicros}`;
}

export class UsageEventRepository extends BaseRepository {
  private insertEventStatement(event: UsageEventRecord) {
    return this.database
      .insert(usageEvent)
      .values({ ...event, raw: sql`${event.raw}` })
      .onConflictDoNothing({ target: usageEvent.idempotency_key });
  }

  private insertEventIfRunChargeUnchanged(
    event: UsageEventRecord,
    runChargeIsUnchanged: SQL,
  ): SQLiteRaw<D1Result> {
    const columns = INSERT_COLUMNS.map((name) => sql.identifier(name));
    const values = INSERT_COLUMNS.map((name) => {
      const value = event[name];

      return sql`${typeof value === "boolean" ? Number(value) : value}`;
    });

    return this.database.run(sql`INSERT INTO ${usageEvent} (${sql.join(columns, sql`, `)})
      SELECT ${sql.join(values, sql`, `)}
      WHERE ${runChargeIsUnchanged}
      ON CONFLICT (idempotency_key) DO NOTHING`);
  }

  private async insertEvent(event: UsageEventRecord): Promise<boolean> {
    const result = await this.insertEventStatement(event);

    return result.meta.changes > 0;
  }

  async insertEventAndApplyBalance(
    event: UsageEventRecord,
    seed: UsageBalanceSeed,
  ): Promise<boolean> {
    if (!event.billable || event.credit_micros === 0) {
      return this.insertEvent(event);
    }

    const pastCeiling = spendPastCeiling(event.credit_micros);
    const results = await this.database.batch([
      this.database.run(sql`INSERT INTO usage_balance (
        id, user_id, period, plan_id, included_credit_micros, grace_credit_micros
        ) SELECT ${`${event.user_id}:${event.period}`}, ${event.user_id}, ${event.period},
          ${seed.planId}, ${seed.includedCreditMicros}, ${seed.graceCreditMicros}
        WHERE NOT EXISTS (SELECT 1 FROM usage_event WHERE idempotency_key = ${event.idempotency_key})
        ON CONFLICT (user_id, period) DO UPDATE SET
          plan_id = excluded.plan_id,
          included_credit_micros = excluded.included_credit_micros,
          grace_credit_micros = excluded.grace_credit_micros,
          updated_at = CURRENT_TIMESTAMP`),
      this.database
        .update(usageBalance)
        .set({
          spent_credit_micros: sql`${usageBalance.spent_credit_micros} + ${event.credit_micros}`,
          overrun_credit_micros: sql`${usageBalance.overrun_credit_micros} + ${whenOverageIs(false, pastCeiling)}`,
          overage_credit_micros: sql`${usageBalance.overage_credit_micros} + ${whenOverageIs(true, pastCeiling)}`,
          last_event_at: sql`MAX(COALESCE(${usageBalance.last_event_at}, ''), ${event.occurred_at})`,
        })
        .where(
          and(
            eq(usageBalance.user_id, event.user_id),
            eq(usageBalance.period, event.period),
            eventNotRecorded(this.database, event.idempotency_key),
          ),
        ),
      this.insertEventStatement(event),
    ]);

    return results[2].meta.changes > 0;
  }

  async getRunChargeState(runId: string): Promise<RunChargeState | null> {
    const row = await this.database
      .select({
        spend_cap_credit_micros: conversationRun.spend_cap_credit_micros,
        usage_refunded_at: conversationRun.usage_refunded_at,
        charged_credit_micros: sql<number>`${this.database
          .select({ charged: totalCreditMicros })
          .from(usageEvent)
          .where(and(eq(usageEvent.run_id, conversationRun.id), eq(usageEvent.billable, true)))}`,
      })
      .from(conversationRun)
      .where(eq(conversationRun.id, runId))
      .get();

    return row
      ? {
          capCreditMicros: row.spend_cap_credit_micros,
          refunded: row.usage_refunded_at !== null,
          chargedCreditMicros: row.charged_credit_micros,
        }
      : null;
  }

  async listRunChargeGroups(runId: string): Promise<RunChargeGroup[]> {
    return this.database
      .select({
        user_id: usageEvent.user_id,
        workspace_id: usageEvent.workspace_id,
        project_id: usageEvent.project_id,
        conversation_id: usageEvent.conversation_id,
        run_attempt: usageEvent.run_attempt,
        period: usageEvent.period,
        source: usageEvent.source,
        vendor: usageEvent.vendor,
        resource: usageEvent.resource,
        unit: usageEvent.unit,
        credit_micros: sql<RunChargeGroup["credit_micros"]>`SUM(${usageEvent.credit_micros})`,
      })
      .from(usageEvent)
      .where(and(eq(usageEvent.run_id, runId), eq(usageEvent.billable, true)))
      .groupBy(
        usageEvent.user_id,
        usageEvent.workspace_id,
        usageEvent.project_id,
        usageEvent.conversation_id,
        usageEvent.run_attempt,
        usageEvent.period,
        usageEvent.source,
        usageEvent.vendor,
        usageEvent.resource,
        usageEvent.unit,
      )
      .having(sql`SUM(${usageEvent.credit_micros}) > 0`);
  }

  async applyRunChargeAdjustments(
    runId: string,
    expectedChargedCreditMicros: number,
    events: readonly UsageEventRecord[],
  ): Promise<boolean> {
    if (events.length === 0) {
      return true;
    }

    let expected = expectedChargedCreditMicros;
    const statements = events.flatMap((event) => {
      const returned = -event.credit_micros;
      const chargeIsUnchanged = runChargeUnchanged(this.database, runId, expected);
      const returnedFromPastCeiling = spendReturnedFromPastCeiling(returned);

      expected -= returned;

      return [
        this.database
          .update(usageBalance)
          .set({
            overrun_credit_micros: sql`MAX(0,
              ${usageBalance.overrun_credit_micros} - ${whenOverageIs(false, returnedFromPastCeiling)})`,
            overage_credit_micros: sql`MAX(0,
              ${usageBalance.overage_credit_micros} - ${whenOverageIs(true, returnedFromPastCeiling)})`,
            spent_credit_micros: sql`MAX(0, ${usageBalance.spent_credit_micros} - ${returned})`,
          })
          .where(
            and(
              eq(usageBalance.user_id, event.user_id),
              eq(usageBalance.period, event.period),
              chargeIsUnchanged,
            ),
          ),
        this.insertEventIfRunChargeUnchanged(event, chargeIsUnchanged),
      ];
    });
    const results = await this.executeStatements(statements);

    return (results.at(-1)?.meta.changes ?? 0) > 0;
  }

  async listUserEvents(params: ListUsageEventsParams): Promise<UsageEventRecordRow[]> {
    const cursor = params.after
      ? precedes(
          [usageEvent.occurred_at, usageEvent.id],
          this.database
            .select({ occurred_at: usageEvent.occurred_at, id: usageEvent.id })
            .from(usageEvent)
            .where(and(eq(usageEvent.id, params.after), eq(usageEvent.user_id, params.userId))),
        )
      : undefined;

    return this.database
      .select(recordColumns)
      .from(usageEvent)
      .where(
        and(
          eq(usageEvent.user_id, params.userId),
          eq(usageEvent.period, params.period),
          params.source ? eq(usageEvent.source, params.source) : undefined,
          cursor,
        ),
      )
      .orderBy(desc(usageEvent.occurred_at), desc(usageEvent.id))
      .limit(params.limit);
  }

  async summariseUserPeriodBy(
    userId: number,
    period: string,
    dimension: "source" | "vendor",
  ): Promise<UsageEventGroupRow[]> {
    const key = usageEvent[dimension];

    return this.database
      .select({
        key,
        cost_micros: totalCostMicros,
        credit_micros: totalCreditMicros,
        event_count: count(),
      })
      .from(usageEvent)
      .where(and(eq(usageEvent.user_id, userId), eq(usageEvent.period, period)))
      .groupBy(key)
      .orderBy(desc(totalCreditMicros));
  }

  async summariseWorkspacePeriodBy(
    workspaceId: string,
    period: string,
    dimension: "source" | "vendor" | "project",
  ): Promise<UsageEventGroupRow[]> {
    const key =
      dimension === "project"
        ? sql<string>`COALESCE(${usageEvent.project_id}, '')`
        : sql<string>`${usageEvent[dimension]}`;

    return this.database
      .select({
        key,
        cost_micros: totalCostMicros,
        credit_micros: totalCreditMicros,
        event_count: count(),
      })
      .from(usageEvent)
      .where(and(eq(usageEvent.workspace_id, workspaceId), eq(usageEvent.period, period)))
      .groupBy(key)
      .orderBy(desc(totalCreditMicros), asc(key));
  }

  async summariseModelUsage(input: {
    workspaceId: string;
    vendor: string;
    resources: readonly string[];
    since: string;
  }): Promise<{
    requests: number;
    input_tokens: number;
    output_tokens: number;
    cost_micros: number;
  }> {
    const row = await this.database
      .select({
        requests: sql<number>`COUNT(DISTINCT COALESCE(${usageEvent.message_id},
          ${usageEvent.completion_id}, ${usageEvent.id}))`,
        input_tokens: sql<number>`COALESCE(SUM(CASE WHEN ${usageEvent.unit} LIKE '%input_tokens'
          THEN ${usageEvent.quantity} ELSE 0 END), 0)`,
        output_tokens: sql<number>`COALESCE(SUM(CASE WHEN ${usageEvent.unit} LIKE '%output_tokens'
          THEN ${usageEvent.quantity} ELSE 0 END), 0)`,
        cost_micros: totalCostMicros,
      })
      .from(usageEvent)
      .where(
        and(
          eq(usageEvent.workspace_id, input.workspaceId),
          eq(usageEvent.source, "model"),
          eq(usageEvent.vendor, input.vendor),
          inArray(usageEvent.resource, input.resources),
          gte(usageEvent.occurred_at, input.since),
          gte(usageEvent.credit_micros, 0),
        ),
      )
      .get();

    return row ?? { requests: 0, input_tokens: 0, output_tokens: 0, cost_micros: 0 };
  }

  async lastModelUseAt(input: {
    workspaceId: string;
    vendor: string;
    resource: string;
  }): Promise<string | null> {
    const row = await this.database
      .select({ occurred_at: sql<string | null>`MAX(${usageEvent.occurred_at})` })
      .from(usageEvent)
      .where(
        and(
          eq(usageEvent.workspace_id, input.workspaceId),
          eq(usageEvent.source, "model"),
          eq(usageEvent.vendor, input.vendor),
          eq(usageEvent.resource, input.resource),
        ),
      )
      .get();

    return row?.occurred_at ?? null;
  }

  async summariseInfrastructureDay(
    day: string,
  ): Promise<Array<{ resource: string; unit: UsageUnit; quantity: number; cost_micros: number }>> {
    return this.database
      .select({
        resource: usageEvent.resource,
        unit: usageEvent.unit,
        quantity: sql<number>`COALESCE(SUM(${usageEvent.quantity}), 0)`,
        cost_micros: totalCostMicros,
      })
      .from(usageEvent)
      .where(
        and(
          eq(usageEvent.source, "infrastructure"),
          gte(usageEvent.occurred_at, `${day}T00:00:00.000Z`),
          lte(usageEvent.occurred_at, `${day}T23:59:59.999Z`),
        ),
      )
      .groupBy(usageEvent.resource, usageEvent.unit);
  }

  async summariseRunSpend(params: {
    period: string;
    teammateContextId?: string;
    recipeInstallationId?: string;
  }): Promise<RunSpendSummaryRow> {
    const empty = { credit_micros: 0, cost_micros: 0, run_count: 0 };
    const { teammateContextId, recipeInstallationId } = params;

    if (!teammateContextId && !recipeInstallationId) {
      return empty;
    }

    const row = await this.database
      .select({
        credit_micros: totalCreditMicros,
        cost_micros: totalCostMicros,
        run_count: distinctRunCount,
      })
      .from(usageEvent)
      .leftJoin(conversationRun, eq(conversationRun.id, usageEvent.run_id))
      .where(
        and(
          eq(usageEvent.period, params.period),
          or(
            teammateContextId
              ? eq(conversationRun.teammate_context_id, teammateContextId)
              : undefined,
            recipeInstallationId
              ? or(
                  eq(conversationRun.recipe_installation_id, recipeInstallationId),
                  this.isRecipeActivity(recipeInstallationId),
                )
              : undefined,
          ),
        ),
      )
      .get();

    return row ?? empty;
  }

  private isRecipeActivity(recipeInstallationId: string) {
    return exists(
      this.database
        .select({ found: sql`1` })
        .from(activityRecord)
        .where(
          and(
            eq(activityRecord.id, usageEvent.activity_id),
            eq(activityRecord.created_by_user_id, usageEvent.user_id),
            isNull(activityRecord.project_id),
            eq(activityRecord.kind, "recipe.execution"),
            eq(activityRecord.group_id, recipeInstallationId),
          ),
        ),
    );
  }

  async summariseWorkspaceSpend(params: {
    workspaceId: string;
    period: string;
    groupBy: "teammate" | "project" | "task";
  }): Promise<(RunSpendSummaryRow & { group_id: string })[]> {
    const groupColumn = {
      teammate: teammateContext.teammate_id,
      project: conversationRun.project_id,
      task: conversationRun.project_task_id,
    }[params.groupBy];

    return this.database
      .select({
        group_id: sql<string>`${groupColumn}`,
        credit_micros: totalCreditMicros,
        cost_micros: totalCostMicros,
        run_count: distinctRunCount,
      })
      .from(usageEvent)
      .innerJoin(conversationRun, eq(conversationRun.id, usageEvent.run_id))
      .innerJoin(project, eq(project.id, conversationRun.project_id))
      .leftJoin(teammateContext, eq(teammateContext.id, conversationRun.teammate_context_id))
      .where(
        and(
          eq(usageEvent.period, params.period),
          eq(project.workspace_id, params.workspaceId),
          isNotNull(groupColumn),
        ),
      )
      .groupBy(groupColumn)
      .orderBy(desc(totalCreditMicros))
      .limit(200);
  }

  async summariseChatRuns(runIds: readonly string[]): Promise<ChatRunUsageEventSummaryRow[]> {
    if (runIds.length === 0) {
      return [];
    }

    return this.database
      .select({
        run_id: requiredColumn(usageEvent.run_id),
        run_attempt: usageEvent.run_attempt,
        source: usageEvent.source,
        event_count: sql<
          ChatRunUsageEventSummaryRow["event_count"]
        >`COALESCE(SUM(CASE WHEN ${usageEvent.credit_micros} < 0 THEN 0 ELSE 1 END), 0)`,
        cost_micros: totalCostMicros,
        credit_micros: totalCreditMicros,
        estimated_price_event_count: sql<
          ChatRunUsageEventSummaryRow["estimated_price_event_count"]
        >`COALESCE(SUM(CASE WHEN ${usageEvent.estimated} = 1 THEN 1 ELSE 0 END), 0)`,
        input_tokens: sql<
          ChatRunUsageEventSummaryRow["input_tokens"]
        >`COALESCE(SUM(CASE WHEN ${usageEvent.unit} LIKE '%input_tokens' THEN ${usageEvent.quantity} ELSE 0 END), 0)`,
        refunded_credit_micros: sql<
          ChatRunUsageEventSummaryRow["refunded_credit_micros"]
        >`COALESCE(SUM(CASE WHEN ${usageEvent.reason} = 'platform_failure_refund'
          THEN -${usageEvent.credit_micros} ELSE 0 END), 0)`,
        absorbed_credit_micros: sql<
          ChatRunUsageEventSummaryRow["absorbed_credit_micros"]
        >`COALESCE(SUM(CASE WHEN ${usageEvent.reason} = 'run_cap_absorbed'
          THEN -${usageEvent.credit_micros} ELSE 0 END), 0)`,
      })
      .from(usageEvent)
      .where(inArray(usageEvent.run_id, runIds))
      .groupBy(usageEvent.run_id, usageEvent.run_attempt, usageEvent.source)
      .orderBy(asc(usageEvent.run_id), asc(usageEvent.run_attempt), asc(usageEvent.source));
  }
}

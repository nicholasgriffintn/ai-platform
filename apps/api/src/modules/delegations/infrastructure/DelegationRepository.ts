import {
  DELEGATION_MAX_DEPTH,
  DELEGATION_MAX_FAN_OUT,
  LIVE_DELEGATION_STATES,
  type Delegation,
  type DelegationResult,
  type DelegationMemoryBinding,
  type DelegationState,
} from "@ngriffin_uk/polychat-schemas";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { and, asc, desc, eq, inArray, sql, count, exists } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { type DelegationRow, delegation } from "~/infrastructure/database/schema";
import { formatDelegation } from "~/modules/delegations/application/delegations";
import type { IEnv } from "~/types";

function isLive() {
  return inArray(delegation.state, [...LIVE_DELEGATION_STATES]);
}

export interface CreateDelegationParams {
  id: string;
  parentConversationId: string;
  childConversationId: string;
  parentRunId: string;
  depth: number;
  teammateId: string;
  goal: string;
  waitFor: Delegation["waitFor"];
  budget: Delegation["budget"];
  memoryBindings?: DelegationMemoryBinding[];
  predecessorDelegationId?: string | null;
  continuationMode?: "new" | "resume" | "fresh";
}

export class DelegationRepository extends BaseRepository<Pick<IEnv, "DB">> {
  async createDelegation(params: CreateDelegationParams): Promise<Delegation> {
    const isNextDepth = sql`${params.depth} = COALESCE(${this.database
      .select({ next: sql`MAX(${delegation.depth}) + 1` })
      .from(delegation)
      .where(eq(delegation.child_conversation_id, params.parentConversationId))}, 1)`;
    const childHasLiveRun = exists(
      this.database
        .select({ found: sql`1` })
        .from(delegation)
        .where(and(eq(delegation.child_conversation_id, params.childConversationId), isLive())),
    );
    const liveRunCount = this.database
      .select({ count: count() })
      .from(delegation)
      .where(
        and(
          eq(delegation.parent_conversation_id, params.parentConversationId),
          eq(delegation.parent_run_id, params.parentRunId),
          isLive(),
        ),
      );
    const row = await this.database.get<DelegationRow | undefined>(sql`INSERT INTO ${delegation} (
         id, parent_conversation_id, child_conversation_id, parent_run_id,
         depth, teammate_id, goal, wait_for, max_credit_micros, max_steps, deadline,
         state, memory_bindings_json, predecessor_delegation_id, continuation_mode
       ) SELECT ${params.id}, ${params.parentConversationId}, ${params.childConversationId},
         ${params.parentRunId}, ${params.depth}, ${params.teammateId}, ${params.goal},
         ${params.waitFor}, ${params.budget.maxCreditMicros}, ${params.budget.maxSteps},
         ${params.budget.deadline}, 'queued', ${JSON.stringify(params.memoryBindings ?? [])},
         ${params.predecessorDelegationId ?? null}, ${params.continuationMode ?? "new"}
       WHERE ${params.depth} BETWEEN 1 AND ${DELEGATION_MAX_DEPTH}
         AND ${isNextDepth}
         AND NOT ${childHasLiveRun}
         AND ${liveRunCount} < ${DELEGATION_MAX_FAN_OUT}
       RETURNING *`);

    if (!row) {
      throw new AssistantError(
        "The delegation depth or concurrent run limit has been reached.",
        ErrorType.PARAMS_ERROR,
        409,
      );
    }

    return formatDelegation(row);
  }

  async getById(id: string): Promise<Delegation | null> {
    const row = await this.database.select().from(delegation).where(eq(delegation.id, id)).get();

    return row ? formatDelegation(row) : null;
  }

  async getByChildConversationId(childConversationId: string): Promise<Delegation | null> {
    const row = await this.database
      .select()
      .from(delegation)
      .where(eq(delegation.child_conversation_id, childConversationId))
      .orderBy(desc(delegation.created_at), desc(delegation.id))
      .limit(1)
      .get();

    return row ? formatDelegation(row) : null;
  }

  async listByParentConversationId(parentConversationId: string): Promise<Delegation[]> {
    const rows = await this.database
      .select()
      .from(delegation)
      .where(eq(delegation.parent_conversation_id, parentConversationId))
      .orderBy(asc(delegation.created_at), asc(delegation.id));

    return rows.map(formatDelegation);
  }

  async listByParentRunId(parentRunId: string): Promise<Delegation[]> {
    const rows = await this.database
      .select()
      .from(delegation)
      .where(eq(delegation.parent_run_id, parentRunId))
      .orderBy(asc(delegation.created_at), asc(delegation.id));

    return rows.map(formatDelegation);
  }

  async countLiveForParent(parentConversationId: string, parentRunId: string): Promise<number> {
    const row = await this.database
      .select({ count: count() })
      .from(delegation)
      .where(
        and(
          eq(delegation.parent_conversation_id, parentConversationId),
          eq(delegation.parent_run_id, parentRunId),
          isLive(),
        ),
      )
      .get();

    return row?.count ?? 0;
  }

  async claimDelegation(id: string): Promise<Delegation | null> {
    const row = await this.database
      .update(delegation)
      .set({
        state: "running",
        updated_at: sql`CASE WHEN ${delegation.state} = 'queued' THEN CURRENT_TIMESTAMP
          ELSE ${delegation.updated_at} END`,
      })
      .where(and(eq(delegation.id, id), inArray(delegation.state, ["queued", "running"])))
      .returning()
      .get();

    return row ? formatDelegation(row) : null;
  }

  async updateState(
    id: string,
    state: DelegationState,
    result: DelegationResult | null = null,
    deliveryUserId?: number,
  ): Promise<Delegation | null> {
    const update = this.database
      .update(delegation)
      .set({ state, result_json: result })
      .where(and(eq(delegation.id, id), isLive()))
      .returning();

    if (LIVE_DELEGATION_STATES.includes(state) || deliveryUserId === undefined) {
      const row = await update.get();

      return row ? formatDelegation(row) : null;
    }

    const [[row]] = await this.database.batch([
      update,
      this.database.run(sql`INSERT OR IGNORE INTO tasks (
             id, task_type, user_id, project_id, task_data, schedule_type, priority,
             created_by, status, attempts, max_attempts
           )
           SELECT ${`delegation_wake_${id}`}, 'delegation_wake', ${deliveryUserId}, NULL,
                  json_object(
                    'parentConversationId', ${delegation.parent_conversation_id},
                    'parentRunId', ${delegation.parent_run_id}
                  ),
                  'immediate', 4, 'user', 'pending', 0, 3
           FROM ${delegation}
           WHERE ${delegation.id} = ${id} AND NOT ${isLive()}`),
    ]);

    return row ? formatDelegation(row) : null;
  }
}

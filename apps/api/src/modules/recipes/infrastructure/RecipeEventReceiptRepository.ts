import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { and, eq, isNull, lte, or, sql } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { delivery } from "~/infrastructure/database/schema";

export type RecipeEventReceiptState = "evaluating" | "skipped" | "queued";

export type RecipeEventClaim =
  | { status: "execute"; executionToken: string }
  | { status: RecipeEventReceiptState; taskId: string | null };

export class RecipeEventReceiptRepository extends BaseRepository {
  async claimEvent(input: {
    id: string;
    triggerId: string;
    eventId: string;
    now: string;
    leaseExpiresAt: string;
  }): Promise<RecipeEventClaim> {
    const executionToken = generateId();
    const inserted = await this.database
      .insert(delivery)
      .values({
        delivery_type: "recipe_event",
        id: input.id,
        trigger_id: input.triggerId,
        event_id: input.eventId,
        state: "evaluating",
        execution_token: executionToken,
        execution_lease_expires_at: input.leaseExpiresAt,
        created_at: input.now,
        updated_at: input.now,
      })
      .onConflictDoNothing();

    if (inserted.meta.changes) {
      return { status: "execute", executionToken };
    }

    const receipt = and(
      eq(delivery.delivery_type, "recipe_event"),
      eq(delivery.id, input.id),
      eq(delivery.trigger_id, input.triggerId),
      eq(delivery.event_id, input.eventId),
    );
    const reclaimed = await this.database
      .update(delivery)
      .set({
        execution_token: executionToken,
        execution_lease_expires_at: input.leaseExpiresAt,
        updated_at: input.now,
      })
      .where(
        and(
          receipt,
          eq(delivery.state, "evaluating"),
          or(
            isNull(delivery.execution_lease_expires_at),
            lte(delivery.execution_lease_expires_at, input.now),
          ),
        ),
      );

    if (reclaimed.meta.changes) {
      return { status: "execute", executionToken };
    }

    const existing = await this.database
      .select({
        state: sql<RecipeEventReceiptState>`${delivery.state}`,
        queued_task_id: delivery.queued_task_id,
      })
      .from(delivery)
      .where(receipt)
      .get();

    if (!existing) {
      throw new AssistantError("Recipe event receipt conflict", ErrorType.CONFLICT_ERROR, 409);
    }

    return { status: existing.state, taskId: existing.queued_task_id };
  }

  async settleEvent(input: {
    id: string;
    triggerId: string;
    executionToken: string;
    state: Exclude<RecipeEventReceiptState, "evaluating">;
    decisionReceipt?: object;
    taskId?: string;
    now: string;
  }): Promise<boolean> {
    const result = await this.database
      .update(delivery)
      .set({
        state: input.state,
        decision_receipt: input.decisionReceipt ? { ...input.decisionReceipt } : null,
        queued_task_id: input.taskId ?? null,
        execution_token: null,
        execution_lease_expires_at: null,
        updated_at: input.now,
      })
      .where(
        and(
          eq(delivery.delivery_type, "recipe_event"),
          eq(delivery.id, input.id),
          eq(delivery.trigger_id, input.triggerId),
          eq(delivery.state, "evaluating"),
          eq(delivery.execution_token, input.executionToken),
        ),
      );

    return result.meta.changes > 0;
  }
}

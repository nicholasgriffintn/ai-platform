import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { and, asc, eq } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { type RecipeComposioTrigger, eventSubscription } from "~/infrastructure/database/schema";

const WEBHOOK_BROKER = "webhook";

export type RecipeWebhookTriggerRecord = Omit<RecipeComposioTrigger, "configuration">;

export class RecipeWebhookTriggerRepository extends BaseRepository {
  async createTrigger(input: {
    installationId: string;
    createdByUserId: number;
    projectId: string | null;
    tokenHash: string;
    condition?: string;
  }): Promise<RecipeWebhookTriggerRecord> {
    const result =
      (await this.database
        .insert(eventSubscription)
        .values({
          broker: WEBHOOK_BROKER,
          id: generateId(),
          installation_id: input.installationId,
          created_by_user_id: input.createdByUserId,
          project_id: input.projectId,
          provider_id: WEBHOOK_BROKER,
          trigger_slug: WEBHOOK_BROKER,
          external_trigger_id: input.tokenHash,
          connected_account_id: "",
          external_user_id: "",
          configuration: {},
          condition: input.condition ?? null,
          status: "active",
        })
        .returning()
        .get()) ?? null;

    if (!result) {
      throw new AssistantError("Failed to create webhook trigger", ErrorType.DATABASE_ERROR);
    }

    return result;
  }

  async getTriggerByTokenHash(tokenHash: string): Promise<RecipeWebhookTriggerRecord | null> {
    return (
      (await this.database
        .select()
        .from(eventSubscription)
        .where(
          and(
            eq(eventSubscription.broker, WEBHOOK_BROKER),
            eq(eventSubscription.external_trigger_id, tokenHash),
          ),
        )
        .get()) ?? null
    );
  }

  async getTriggerForOwner(
    triggerId: string,
    userId: number,
  ): Promise<RecipeWebhookTriggerRecord | null> {
    return (
      (await this.database
        .select()
        .from(eventSubscription)
        .where(
          and(
            eq(eventSubscription.broker, WEBHOOK_BROKER),
            eq(eventSubscription.id, triggerId),
            eq(eventSubscription.created_by_user_id, userId),
          ),
        )
        .get()) ?? null
    );
  }

  async listInstallationTriggers(
    installationId: string,
    userId: number,
  ): Promise<RecipeWebhookTriggerRecord[]> {
    return this.database
      .select()
      .from(eventSubscription)
      .where(
        and(
          eq(eventSubscription.broker, WEBHOOK_BROKER),
          eq(eventSubscription.installation_id, installationId),
          eq(eventSubscription.created_by_user_id, userId),
        ),
      )
      .orderBy(asc(eventSubscription.created_at));
  }

  async updateStatus(
    triggerId: string,
    userId: number,
    status: "active" | "paused",
  ): Promise<RecipeWebhookTriggerRecord | null> {
    return (
      (await this.database
        .update(eventSubscription)
        .set({ status, last_error: null })
        .where(
          and(
            eq(eventSubscription.broker, "webhook"),
            eq(eventSubscription.id, triggerId),
            eq(eventSubscription.created_by_user_id, userId),
          ),
        )
        .returning()
        .get()) ?? null
    );
  }

  async rotateToken(
    triggerId: string,
    userId: number,
    tokenHash: string,
  ): Promise<RecipeWebhookTriggerRecord | null> {
    return (
      (await this.database
        .update(eventSubscription)
        .set({ external_trigger_id: tokenHash })
        .where(
          and(
            eq(eventSubscription.broker, "webhook"),
            eq(eventSubscription.id, triggerId),
            eq(eventSubscription.created_by_user_id, userId),
          ),
        )
        .returning()
        .get()) ?? null
    );
  }

  async deleteTrigger(triggerId: string, userId: number): Promise<boolean> {
    const result = await this.database
      .delete(eventSubscription)
      .where(
        and(
          eq(eventSubscription.broker, "webhook"),
          eq(eventSubscription.id, triggerId),
          eq(eventSubscription.created_by_user_id, userId),
        ),
      );

    return Boolean(result.meta?.changes);
  }
}

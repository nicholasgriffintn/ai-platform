import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { parseJsonRecord } from "@ngriffin_uk/polychat-utility-server/json";
import { and, asc, eq } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { type RecipeComposioTrigger, eventSubscription } from "~/infrastructure/database/schema";
import { keepValue } from "~/infrastructure/database/sql";

export interface RecipeComposioTriggerRecord extends Omit<RecipeComposioTrigger, "configuration"> {
  configuration: Record<string, unknown>;
}

function parseTrigger(record: RecipeComposioTrigger): RecipeComposioTriggerRecord {
  return {
    ...record,
    configuration:
      typeof record.configuration === "string"
        ? parseJsonRecord(record.configuration)
        : record.configuration,
  };
}

export class RecipeComposioTriggerRepository extends BaseRepository {
  async createTrigger(input: {
    installationId: string;
    createdByUserId: number;
    projectId?: string | null;
    providerId: string;
    triggerSlug: string;
    externalTriggerId: string;
    connectedAccountId: string;
    externalUserId: string;
    configuration?: Record<string, unknown>;
    condition?: string;
  }): Promise<RecipeComposioTriggerRecord> {
    const result = await this.database
      .insert(eventSubscription)
      .values({
        broker: "composio",
        id: generateId(),
        installation_id: input.installationId,
        created_by_user_id: input.createdByUserId,
        project_id: input.projectId ?? null,
        provider_id: input.providerId,
        trigger_slug: input.triggerSlug,
        external_trigger_id: input.externalTriggerId,
        connected_account_id: input.connectedAccountId,
        external_user_id: input.externalUserId,
        configuration: input.configuration ?? {},
        condition: input.condition ?? null,
        status: "active",
      })
      .returning()
      .get();

    if (!result) {
      throw new AssistantError(
        "Failed to create recipe Composio trigger",
        ErrorType.DATABASE_ERROR,
      );
    }

    return parseTrigger(result);
  }

  async getTriggerByExternalId(
    externalTriggerId: string,
  ): Promise<RecipeComposioTriggerRecord | null> {
    const result = await this.database
      .select()
      .from(eventSubscription)
      .where(
        and(
          eq(eventSubscription.broker, "composio"),
          eq(eventSubscription.external_trigger_id, externalTriggerId),
        ),
      )
      .get();

    return result ? parseTrigger(result) : null;
  }

  async getTriggerForOwner(
    triggerId: string,
    userId: number,
  ): Promise<RecipeComposioTriggerRecord | null> {
    const result = await this.database
      .select()
      .from(eventSubscription)
      .where(
        and(
          eq(eventSubscription.broker, "composio"),
          eq(eventSubscription.id, triggerId),
          eq(eventSubscription.created_by_user_id, userId),
        ),
      )
      .get();

    return result ? parseTrigger(result) : null;
  }

  async listInstallationTriggers(
    installationId: string,
    userId: number,
  ): Promise<RecipeComposioTriggerRecord[]> {
    const results = await this.database
      .select()
      .from(eventSubscription)
      .where(
        and(
          eq(eventSubscription.broker, "composio"),
          eq(eventSubscription.installation_id, installationId),
          eq(eventSubscription.created_by_user_id, userId),
        ),
      )
      .orderBy(asc(eventSubscription.created_at));

    return results.map(parseTrigger);
  }

  async listTriggersByConnectedAccountId(
    connectedAccountId: string,
  ): Promise<RecipeComposioTriggerRecord[]> {
    const results = await this.database
      .select()
      .from(eventSubscription)
      .where(
        and(
          eq(eventSubscription.broker, "composio"),
          eq(eventSubscription.connected_account_id, connectedAccountId),
        ),
      );

    return results.map(parseTrigger);
  }

  async markConnectedAccountError(connectedAccountId: string, lastError: string): Promise<number> {
    const result = await this.database
      .update(eventSubscription)
      .set({
        status: "error",
        last_error: lastError,
        updated_at: keepValue(eventSubscription.updated_at),
      })
      .where(
        and(
          eq(eventSubscription.broker, "composio"),
          eq(eventSubscription.connected_account_id, connectedAccountId),
        ),
      );

    return result.meta?.changes ?? 0;
  }

  async markExternalTriggerError(externalTriggerId: string, lastError: string): Promise<number> {
    const result = await this.database
      .update(eventSubscription)
      .set({
        status: "error",
        last_error: lastError,
        updated_at: keepValue(eventSubscription.updated_at),
      })
      .where(
        and(
          eq(eventSubscription.broker, "composio"),
          eq(eventSubscription.external_trigger_id, externalTriggerId),
        ),
      );

    return result.meta?.changes ?? 0;
  }

  async updateStatus(
    triggerId: string,
    userId: number,
    status: "active" | "paused" | "error",
    lastError?: string | null,
  ): Promise<RecipeComposioTriggerRecord | null> {
    const result = await this.database
      .update(eventSubscription)
      .set({ status, last_error: lastError ?? null })
      .where(
        and(
          eq(eventSubscription.broker, "composio"),
          eq(eventSubscription.id, triggerId),
          eq(eventSubscription.created_by_user_id, userId),
        ),
      )
      .returning()
      .get();

    return result ? parseTrigger(result) : null;
  }

  async deleteTrigger(triggerId: string, userId: number): Promise<boolean> {
    const result = await this.database
      .delete(eventSubscription)
      .where(
        and(
          eq(eventSubscription.broker, "composio"),
          eq(eventSubscription.id, triggerId),
          eq(eventSubscription.created_by_user_id, userId),
        ),
      );

    return Boolean(result.meta?.changes);
  }
}

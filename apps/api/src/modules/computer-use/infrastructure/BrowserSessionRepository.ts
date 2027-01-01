import type { BrowserCredentialSource, BrowserProvider } from "@ngriffin_uk/polychat-schemas";
import { and, eq, getTableColumns, isNull } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { providerSession } from "~/infrastructure/database/schema";
import { currentTimestamp, requiredColumn, typedColumn } from "~/infrastructure/database/sql";

const browserSessionColumns = {
  ...getTableColumns(providerSession),
  conversation_id: requiredColumn(providerSession.conversation_id),
  credential_source: requiredColumn(providerSession.credential_source),
  tool_call_id: requiredColumn(providerSession.tool_call_id),
  input_hash: requiredColumn(providerSession.input_hash),
  creation_claimed: requiredColumn(providerSession.creation_claimed),
  model: requiredColumn(providerSession.model),
  provider: typedColumn<BrowserSessionRecord["provider"]>(providerSession.provider),
};

export interface BrowserSessionRecord {
  id: string;
  user_id: number;
  conversation_id: string;
  workspace_id: string | null;
  provider: BrowserProvider;
  credential_source: BrowserCredentialSource;
  provider_session_id: string | null;
  tool_call_id: string;
  input_hash: string;
  creation_claimed: number;
  creation_started_at: number | null;
  last_error: string | null;
  model: string;
  destroyed_at: string | null;
}

export class BrowserSessionRepository extends BaseRepository {
  async get(id: string): Promise<BrowserSessionRecord | null> {
    return (
      (await this.database
        .select(browserSessionColumns)
        .from(providerSession)
        .where(and(eq(providerSession.session_type, "browser"), eq(providerSession.id, id)))
        .get()) ?? null
    );
  }

  async reserve(
    input: Omit<
      BrowserSessionRecord,
      | "provider_session_id"
      | "destroyed_at"
      | "creation_claimed"
      | "creation_started_at"
      | "last_error"
    >,
  ): Promise<BrowserSessionRecord> {
    await this.database
      .insert(providerSession)
      .values({
        session_type: "browser",
        id: input.id,
        user_id: input.user_id,
        conversation_id: input.conversation_id,
        workspace_id: input.workspace_id,
        provider: input.provider,
        credential_source: input.credential_source,
        tool_call_id: input.tool_call_id,
        model: input.model,
        input_hash: input.input_hash,
      })
      .onConflictDoNothing();
    const record =
      (await this.database
        .select(browserSessionColumns)
        .from(providerSession)
        .where(
          and(
            eq(providerSession.session_type, "browser"),
            eq(providerSession.user_id, input.user_id),
            eq(providerSession.conversation_id, input.conversation_id),
            eq(providerSession.tool_call_id, input.tool_call_id),
          ),
        )
        .get()) ?? null;

    if (!record) {
      throw new Error("Browser session could not be reserved");
    }

    return record;
  }

  async bind(id: string, providerSessionId: string): Promise<void> {
    await this.database
      .update(providerSession)
      .set({ provider_session_id: providerSessionId })
      .where(
        and(
          eq(providerSession.session_type, "browser"),
          eq(providerSession.id, id),
          isNull(providerSession.provider_session_id),
          isNull(providerSession.destroyed_at),
        ),
      );
  }

  async claimCreation(id: string): Promise<boolean> {
    const claimed = await this.database
      .update(providerSession)
      .set({ creation_claimed: 1, creation_started_at: Date.now() })
      .where(
        and(
          eq(providerSession.session_type, "browser"),
          eq(providerSession.id, id),
          eq(providerSession.creation_claimed, 0),
          isNull(providerSession.destroyed_at),
        ),
      )
      .returning({ id: providerSession.id })
      .get();

    return Boolean(claimed);
  }

  async setStartupError(id: string): Promise<void> {
    await this.database
      .update(providerSession)
      .set({
        last_error:
          "Browser startup could not be confirmed. Refresh to recover the same session before trying another task.",
      })
      .where(and(eq(providerSession.session_type, "browser"), eq(providerSession.id, id)));
  }

  async markDestroyed(id: string): Promise<void> {
    await this.database
      .update(providerSession)
      .set({ destroyed_at: currentTimestamp })
      .where(and(eq(providerSession.session_type, "browser"), eq(providerSession.id, id)));
  }
}

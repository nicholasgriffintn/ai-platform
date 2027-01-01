import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { and, desc, eq, getTableColumns, sql } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { providerConnection } from "~/infrastructure/database/schema";
import { typedColumn } from "~/infrastructure/database/sql";

const providerConnectionColumns = {
  ...getTableColumns(providerConnection),
  encrypted_data: typedColumn<ProviderConnectionRecord["encrypted_data"]>(
    providerConnection.encrypted_data,
  ),
  metadata: typedColumn<ProviderConnectionRecord["metadata"]>(providerConnection.metadata),
};

export interface ProviderConnectionRecord {
  id: string;
  user_id: number;
  provider: string;
  kind: string;
  external_id: string;
  status: "connected" | "invalid" | "revoked";
  encrypted_data: string;
  metadata: string;
  created_at: string;
  updated_at: string | null;
}

export class ProviderConnectionRepository extends BaseRepository {
  async upsertConnection(input: {
    userId: number;
    provider: string;
    kind: string;
    externalId?: string | null;
    status?: ProviderConnectionRecord["status"];
    encryptedData: Record<string, unknown>;
    metadata?: Record<string, unknown>;
  }): Promise<ProviderConnectionRecord> {
    const existing = await this.getConnection(
      input.userId,
      input.provider,
      input.kind,
      input.externalId ?? "",
    );

    if (existing) {
      await this.database
        .update(providerConnection)
        .set({
          encrypted_data: input.encryptedData,
          metadata: input.metadata ?? {},
          status: input.status ?? "connected",
        })
        .where(eq(providerConnection.id, existing.id));

      return (await this.getConnectionById(existing.id)) ?? existing;
    }

    const connection =
      (await this.database
        .insert(providerConnection)
        .values({
          id: generateId(),
          user_id: input.userId,
          provider: input.provider,
          kind: input.kind,
          external_id: input.externalId ?? "",
          status: input.status ?? "connected",
          encrypted_data: input.encryptedData,
          metadata: input.metadata ?? {},
        })
        .returning(providerConnectionColumns)
        .get()) ?? null;

    if (!connection) {
      throw new AssistantError("Failed to create connection", ErrorType.DATABASE_ERROR);
    }

    return connection;
  }

  async getConnectionById(connectionId: string): Promise<ProviderConnectionRecord | null> {
    return (
      (await this.database
        .select(providerConnectionColumns)
        .from(providerConnection)
        .where(eq(providerConnection.id, connectionId))
        .get()) ?? null
    );
  }

  async getConnection(
    userId: number,
    provider: string,
    kind: string,
    externalId?: string | null,
  ): Promise<ProviderConnectionRecord | null> {
    return (
      (await this.database
        .select(providerConnectionColumns)
        .from(providerConnection)
        .where(
          and(
            eq(providerConnection.user_id, userId),
            eq(providerConnection.provider, provider),
            eq(providerConnection.kind, kind),
            eq(providerConnection.external_id, externalId ?? ""),
          ),
        )
        .get()) ?? null
    );
  }

  async getConnectionByExternalId(
    provider: string,
    kind: string,
    externalId: string,
  ): Promise<ProviderConnectionRecord | null> {
    return (
      (await this.database
        .select(providerConnectionColumns)
        .from(providerConnection)
        .where(
          and(
            eq(providerConnection.provider, provider),
            eq(providerConnection.kind, kind),
            eq(providerConnection.external_id, externalId),
          ),
        )
        .get()) ?? null
    );
  }

  async markExternalConnectionInvalid(
    kind: string,
    externalId: string,
    metadataPatch: Record<string, unknown>,
  ): Promise<void> {
    await this.database
      .update(providerConnection)
      .set({
        status: "invalid",
        metadata: sql`json_patch(${providerConnection.metadata}, ${JSON.stringify(metadataPatch)})`,
      })
      .where(
        and(eq(providerConnection.kind, kind), eq(providerConnection.external_id, externalId)),
      );
  }

  async markExternalConnectionValid(
    kind: string,
    externalId: string,
    metadataPatch: Record<string, unknown>,
  ): Promise<void> {
    await this.database
      .update(providerConnection)
      .set({
        status: "connected",
        metadata: sql`json_patch(${providerConnection.metadata}, ${JSON.stringify(metadataPatch)})`,
      })
      .where(
        and(eq(providerConnection.kind, kind), eq(providerConnection.external_id, externalId)),
      );
  }

  async listConnections(userId: number, provider?: string): Promise<ProviderConnectionRecord[]> {
    return this.database
      .select(providerConnectionColumns)
      .from(providerConnection)
      .where(
        and(
          eq(providerConnection.user_id, userId),
          provider === undefined ? undefined : eq(providerConnection.provider, provider),
        ),
      )
      .orderBy(desc(providerConnection.updated_at), desc(providerConnection.created_at));
  }

  async deleteConnection(
    userId: number,
    provider: string,
    kind: string,
    externalId?: string | null,
  ): Promise<void> {
    await this.database
      .delete(providerConnection)
      .where(
        and(
          eq(providerConnection.user_id, userId),
          eq(providerConnection.provider, provider),
          eq(providerConnection.kind, kind),
          eq(providerConnection.external_id, externalId ?? ""),
        ),
      );
  }
}

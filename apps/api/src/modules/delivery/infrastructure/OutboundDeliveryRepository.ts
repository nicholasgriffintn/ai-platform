import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { parseJsonRecord } from "@ngriffin_uk/polychat-utility-server/json";
import { and, eq, getTableColumns } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { type OutboundDeliveryRow, delivery } from "~/infrastructure/database/schema";
import { requiredColumn, typedColumn } from "~/infrastructure/database/sql";

const outboundDeliveryColumns = {
  ...getTableColumns(delivery),
  updated_at: requiredColumn(delivery.updated_at),
  user_id: requiredColumn(delivery.user_id),
  kind: requiredColumn(delivery.kind),
  scope_id: requiredColumn(delivery.scope_id),
  operation_id: requiredColumn(delivery.operation_id),
  payload_digest: requiredColumn(delivery.payload_digest),
  payload_json: requiredColumn(delivery.payload_json),
  state: typedColumn<OutboundDeliveryRow["state"]>(delivery.state),
};

export interface OutboundDeliveryRecord {
  id: string;
  userId: number;
  kind: string;
  scopeId: string;
  operationId: string;
  payloadDigest: string;
  payload: Record<string, unknown>;
  state: "prepared" | "sending" | "sent" | "indeterminate";
  executionToken: string | null;
  executionLeaseExpiresAt: string | null;
  sentAt: string | null;
}

function parseDelivery(row: OutboundDeliveryRow): OutboundDeliveryRecord {
  const payload = parseJsonRecord(row.payload_json);

  return {
    id: row.id,
    userId: row.user_id,
    kind: row.kind,
    scopeId: row.scope_id,
    operationId: row.operation_id,
    payloadDigest: row.payload_digest,
    payload,
    state: row.state,
    executionToken: row.execution_token,
    executionLeaseExpiresAt: row.execution_lease_expires_at,
    sentAt: row.sent_at,
  };
}

export class OutboundDeliveryRepository extends BaseRepository {
  async prepare(input: {
    id: string;
    userId: number;
    kind: string;
    scopeId: string;
    operationId: string;
    payloadDigest: string;
    payload: Record<string, unknown>;
  }): Promise<OutboundDeliveryRecord> {
    const now = new Date().toISOString();

    await this.database
      .insert(delivery)
      .values({
        delivery_type: "outbound",
        id: input.id,
        user_id: input.userId,
        kind: input.kind,
        scope_id: input.scopeId,
        operation_id: input.operationId,
        payload_digest: input.payloadDigest,
        payload_json: input.payload,
        state: "prepared",
        created_at: now,
        updated_at: now,
      })
      .onConflictDoNothing();
    const row = await this.database
      .select(outboundDeliveryColumns)
      .from(delivery)
      .where(
        and(
          eq(delivery.delivery_type, "outbound"),
          eq(delivery.id, input.id),
          eq(delivery.user_id, input.userId),
        ),
      )
      .get();

    if (
      !row ||
      row.kind !== input.kind ||
      row.scope_id !== input.scopeId ||
      row.operation_id !== input.operationId ||
      row.payload_digest !== input.payloadDigest
    ) {
      throw new AssistantError(
        "Outbound operation conflicts with an existing delivery",
        ErrorType.CONFLICT_ERROR,
        409,
      );
    }

    return parseDelivery(row);
  }

  async begin(input: {
    id: string;
    userId: number;
    executionToken: string;
    now: string;
    leaseExpiresAt: string;
  }): Promise<"execute" | "sent" | "in_progress" | "indeterminate"> {
    const claimed = await this.database
      .update(delivery)
      .set({
        state: "sending",
        execution_token: input.executionToken,
        execution_lease_expires_at: input.leaseExpiresAt,
        updated_at: input.now,
      })
      .where(
        and(
          eq(delivery.delivery_type, "outbound"),
          eq(delivery.id, input.id),
          eq(delivery.user_id, input.userId),
          eq(delivery.state, "prepared"),
        ),
      )
      .returning(outboundDeliveryColumns)
      .get();

    if (claimed) {
      return "execute";
    }

    const current = await this.database
      .select(outboundDeliveryColumns)
      .from(delivery)
      .where(
        and(
          eq(delivery.delivery_type, "outbound"),
          eq(delivery.id, input.id),
          eq(delivery.user_id, input.userId),
        ),
      )
      .get();

    if (!current) {
      throw new AssistantError("Outbound delivery not found", ErrorType.NOT_FOUND, 404);
    }

    if (current.state === "sent") {
      return "sent";
    }

    if (current.state === "indeterminate") {
      return "indeterminate";
    }

    if (
      current.state === "sending" &&
      current.execution_lease_expires_at &&
      current.execution_lease_expires_at > input.now
    ) {
      return "in_progress";
    }

    await this.database
      .update(delivery)
      .set({ state: "indeterminate", updated_at: input.now })
      .where(
        and(
          eq(delivery.delivery_type, "outbound"),
          eq(delivery.id, input.id),
          eq(delivery.user_id, input.userId),
          eq(delivery.state, "sending"),
        ),
      );

    return "indeterminate";
  }

  async complete(input: {
    id: string;
    userId: number;
    executionToken: string;
    sentAt: string;
  }): Promise<boolean> {
    const result = await this.database
      .update(delivery)
      .set({ state: "sent", sent_at: input.sentAt, updated_at: input.sentAt })
      .where(
        and(
          eq(delivery.delivery_type, "outbound"),
          eq(delivery.id, input.id),
          eq(delivery.user_id, input.userId),
          eq(delivery.state, "sending"),
          eq(delivery.execution_token, input.executionToken),
        ),
      );

    return Boolean(result.meta?.changes);
  }

  async markIndeterminate(input: {
    id: string;
    userId: number;
    executionToken: string;
    recordedAt: string;
  }): Promise<void> {
    await this.database
      .update(delivery)
      .set({ state: "indeterminate", updated_at: input.recordedAt })
      .where(
        and(
          eq(delivery.delivery_type, "outbound"),
          eq(delivery.id, input.id),
          eq(delivery.user_id, input.userId),
          eq(delivery.state, "sending"),
          eq(delivery.execution_token, input.executionToken),
        ),
      );
  }
}

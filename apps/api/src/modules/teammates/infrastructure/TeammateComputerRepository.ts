import type { TeammateComputer, TeammateComputerLease } from "@ngriffin_uk/polychat-schemas";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { and, eq, inArray, isNotNull, isNull, lte, ne, or, sql } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { type TeammateComputerRow, teammateContext } from "~/infrastructure/database/schema";
import { currentTimestamp, keepValue } from "~/infrastructure/database/sql";
import { computerColumns } from "~/infrastructure/database/teammate-computer-storage";
import type { IEnv } from "~/types";

export interface TeammateComputerRecord extends TeammateComputer {
  providerHandle: string | null;
  leaseFence: number;
}

function formatComputer(row: TeammateComputerRow): TeammateComputerRecord {
  const storedLease: TeammateComputerLease | null =
    row.lease_kind && row.lease_owner_id && row.lease_expires_at && row.lease_fence > 0
      ? {
          kind: row.lease_kind,
          ownerId: row.lease_owner_id,
          expiresAt: row.lease_expires_at,
          fence: row.lease_fence,
        }
      : null;
  const lease = storedLease && Date.parse(storedLease.expiresAt) > Date.now() ? storedLease : null;

  return {
    id: row.id,
    contextId: row.context_id,
    provider: row.provider,
    providerHandle: row.provider_handle,
    leaseFence: row.lease_fence,
    checkpointReference: row.checkpoint_reference,
    status: row.status === "takeover" && !lease ? "ready" : row.status,
    lease,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const statusAfterTakeover = sql`CASE WHEN ${teammateContext.computer_status} = 'takeover'
  THEN 'ready' ELSE ${teammateContext.computer_status} END`;

export class TeammateComputerRepository extends BaseRepository<Pick<IEnv, "DB">> {
  async getByContextId(contextId: string): Promise<TeammateComputerRecord | null> {
    const row = await this.database
      .select(computerColumns)
      .from(teammateContext)
      .where(and(eq(teammateContext.id, contextId), isNotNull(teammateContext.computer_id)))
      .get();

    return row ? formatComputer(row) : null;
  }

  async ensure(contextId: string, provider: string): Promise<TeammateComputerRecord> {
    await this.database
      .update(teammateContext)
      .set({
        computer_id: `teammate_computer_${generateId()}`,
        computer_provider: provider,
        computer_status: "stopped",
        computer_lease_fence: 0,
        computer_created_at: currentTimestamp,
        computer_updated_at: currentTimestamp,
        updated_at: keepValue(teammateContext.updated_at),
      })
      .where(and(eq(teammateContext.id, contextId), isNull(teammateContext.computer_id)));
    const computer = await this.getByContextId(contextId);

    if (!computer) {
      throw new Error("Teammate computer could not be created");
    }

    return computer;
  }

  async updateState(params: {
    id: string;
    status: TeammateComputer["status"];
    providerHandle?: string | null;
    checkpointReference?: string | null;
    lastError?: string | null;
    expectedFence?: number;
  }): Promise<TeammateComputerRecord | null> {
    const row = await this.database
      .update(teammateContext)
      .set({
        computer_status: params.status,
        computer_provider_handle: params.providerHandle,
        computer_checkpoint_reference: params.checkpointReference,
        computer_last_error: params.lastError ?? null,
        computer_updated_at: currentTimestamp,
        updated_at: keepValue(teammateContext.updated_at),
      })
      .where(
        and(
          eq(teammateContext.computer_id, params.id),
          params.expectedFence === undefined
            ? undefined
            : eq(teammateContext.computer_lease_fence, params.expectedFence),
        ),
      )
      .returning(computerColumns)
      .get();

    return row ? formatComputer(row) : null;
  }

  async claimProvisioning(id: string): Promise<TeammateComputerRecord | null> {
    const row = await this.database
      .update(teammateContext)
      .set({
        computer_status: "provisioning",
        computer_last_error: null,
        computer_updated_at: currentTimestamp,
        updated_at: keepValue(teammateContext.updated_at),
      })
      .where(
        and(
          eq(teammateContext.computer_id, id),
          or(
            inArray(teammateContext.computer_status, ["stopped", "error", "destroyed"]),
            and(
              eq(teammateContext.computer_status, "provisioning"),
              lte(teammateContext.computer_updated_at, sql`datetime('now', '-5 minutes')`),
            ),
          ),
          or(
            isNull(teammateContext.computer_lease_expires_at),
            lte(teammateContext.computer_lease_expires_at, currentTimestamp),
          ),
        ),
      )
      .returning(computerColumns)
      .get();

    return row ? formatComputer(row) : null;
  }

  async acquireLease(params: {
    id: string;
    kind: TeammateComputerLease["kind"];
    ownerId: string;
    expiresAt: string;
    now: string;
  }): Promise<TeammateComputerRecord | null> {
    const row = await this.database
      .update(teammateContext)
      .set({
        computer_lease_kind: params.kind,
        computer_lease_owner_id: params.ownerId,
        computer_lease_expires_at: params.expiresAt,
        computer_lease_fence: sql`${teammateContext.computer_lease_fence} + 1`,
        computer_status: params.kind === "user" ? "takeover" : statusAfterTakeover,
        computer_updated_at: currentTimestamp,
        updated_at: keepValue(teammateContext.updated_at),
      })
      .where(
        and(
          eq(teammateContext.computer_id, params.id),
          ne(teammateContext.computer_status, "destroyed"),
          or(
            isNull(teammateContext.computer_lease_expires_at),
            lte(teammateContext.computer_lease_expires_at, params.now),
            eq(teammateContext.computer_lease_owner_id, params.ownerId),
          ),
        ),
      )
      .returning(computerColumns)
      .get();

    return row ? formatComputer(row) : null;
  }

  async forceAcquireLease(params: {
    id: string;
    ownerId: string;
    expiresAt: string;
  }): Promise<TeammateComputerRecord | null> {
    const row = await this.database
      .update(teammateContext)
      .set({
        computer_lease_kind: "user",
        computer_lease_owner_id: params.ownerId,
        computer_lease_expires_at: params.expiresAt,
        computer_lease_fence: sql`${teammateContext.computer_lease_fence} + 1`,
        computer_updated_at: currentTimestamp,
        updated_at: keepValue(teammateContext.updated_at),
      })
      .where(
        and(
          eq(teammateContext.computer_id, params.id),
          ne(teammateContext.computer_status, "destroyed"),
        ),
      )
      .returning(computerColumns)
      .get();

    return row ? formatComputer(row) : null;
  }

  async releaseLease(params: {
    id: string;
    ownerId: string;
    fence: number;
  }): Promise<TeammateComputerRecord | null> {
    const row = await this.database
      .update(teammateContext)
      .set({
        computer_lease_kind: null,
        computer_lease_owner_id: null,
        computer_lease_expires_at: null,
        computer_status: statusAfterTakeover,
        computer_updated_at: currentTimestamp,
        updated_at: keepValue(teammateContext.updated_at),
      })
      .where(
        and(
          eq(teammateContext.computer_id, params.id),
          eq(teammateContext.computer_lease_owner_id, params.ownerId),
          eq(teammateContext.computer_lease_fence, params.fence),
        ),
      )
      .returning(computerColumns)
      .get();

    return row ? formatComputer(row) : null;
  }
}

import {
  machineHeartbeatSchema,
  type MachineCapability,
  type MachineHeartbeat,
  type MachineRuntime,
} from "@ngriffin_uk/polychat-schemas";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";
import { and, desc, eq, sql, exists, ne } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { machine, resourceGrant, scopedConfiguration } from "~/infrastructure/database/schema";
import {
  currentTimestamp,
  excluded,
  requiredColumn,
  typedColumn,
} from "~/infrastructure/database/sql";

interface MachineRow {
  user_id: number;
  machine_id: string;
  label: string;
  platform: MachineHeartbeat["platform"];
  app_version: string;
  runtimes: string;
  capabilities: string;
  last_seen_at: string;
  created_at: string;
  updated_at: string;
}

export interface StoredMachine {
  userId: number;
  machineId: string;
  label: string;
  platform: MachineHeartbeat["platform"];
  appVersion: string;
  runtimes: MachineRuntime[];
  capabilities: MachineCapability[];
  lastSeenAt: string;
}

function toStoredMachine(row: MachineRow): StoredMachine {
  const heartbeat = machineHeartbeatSchema.parse({
    machineId: row.machine_id,
    label: row.label,
    platform: row.platform,
    appVersion: row.app_version,
    runtimes: safeParseJson<unknown>(row.runtimes) ?? [],
    capabilities: safeParseJson<unknown>(row.capabilities) ?? [],
  });

  return {
    userId: row.user_id,
    ...heartbeat,
    lastSeenAt: row.last_seen_at,
  };
}

const machineColumns = {
  user_id: machine.user_id,
  machine_id: machine.machine_id,
  label: machine.label,
  platform: machine.platform,
  app_version: machine.app_version,
  runtimes: typedColumn<MachineRow["runtimes"]>(machine.runtimes),
  capabilities: typedColumn<MachineRow["capabilities"]>(machine.capabilities),
  last_seen_at: machine.last_seen_at,
  created_at: machine.created_at,
  updated_at: requiredColumn(machine.updated_at),
};

const ownerSharesMachines = and(
  eq(scopedConfiguration.kind, "preferences"),
  eq(scopedConfiguration.user_id, machine.user_id),
  sql`json_extract(${scopedConfiguration.payload}, '$.share_machines_with_work') = 1`,
  sql`COALESCE(json_extract(${scopedConfiguration.payload}, '$.advertise_machines'), 1) != 0`,
);

export class MachineRepository extends BaseRepository {
  async upsert(userId: number, heartbeat: MachineHeartbeat): Promise<void> {
    await this.database
      .insert(machine)
      .values({
        user_id: userId,
        machine_id: heartbeat.machineId,
        label: heartbeat.label,
        platform: heartbeat.platform,
        app_version: heartbeat.appVersion,
        runtimes: heartbeat.runtimes,
        capabilities: heartbeat.capabilities,
        last_seen_at: currentTimestamp,
      })
      .onConflictDoUpdate({
        target: [machine.user_id, machine.machine_id],
        set: {
          label: excluded(machine.label),
          platform: excluded(machine.platform),
          app_version: excluded(machine.app_version),
          runtimes: excluded(machine.runtimes),
          capabilities: excluded(machine.capabilities),
          last_seen_at: currentTimestamp,
        },
      });
  }

  async listForUser(userId: number): Promise<StoredMachine[]> {
    const rows = await this.database
      .select(machineColumns)
      .from(machine)
      .where(eq(machine.user_id, userId))
      .orderBy(desc(machine.last_seen_at), machine.machine_id);

    return rows.map(toStoredMachine);
  }

  async listSharedInWorkspace(workspaceId: string): Promise<StoredMachine[]> {
    const rows = await this.database
      .select(machineColumns)
      .from(machine)
      .innerJoin(
        resourceGrant,
        and(
          eq(resourceGrant.kind, "membership"),
          eq(resourceGrant.workspace_id, workspaceId),
          eq(resourceGrant.user_id, machine.user_id),
        ),
      )
      .innerJoin(scopedConfiguration, ownerSharesMachines)
      .orderBy(desc(machine.last_seen_at), machine.machine_id);

    return rows.map(toStoredMachine);
  }

  async findAccessible(requesterId: number, machineId: string): Promise<StoredMachine | null> {
    const ownerMembership = alias(resourceGrant, "owner_membership");
    const sharesWorkspaceWithOwner = exists(
      this.database
        .select({ found: sql`1` })
        .from(resourceGrant)
        .innerJoin(
          ownerMembership,
          and(
            eq(ownerMembership.kind, "membership"),
            eq(ownerMembership.workspace_id, resourceGrant.workspace_id),
            eq(ownerMembership.user_id, machine.user_id),
          ),
        )
        .where(and(eq(resourceGrant.kind, "membership"), eq(resourceGrant.user_id, requesterId))),
    );
    const sharedMachine = this.database
      .select(machineColumns)
      .from(machine)
      .innerJoin(scopedConfiguration, ownerSharesMachines)
      .where(
        and(
          eq(machine.machine_id, machineId),
          ne(machine.user_id, requesterId),
          sharesWorkspaceWithOwner,
        ),
      );
    const [row] = await this.database
      .select(machineColumns)
      .from(machine)
      .where(and(eq(machine.machine_id, machineId), eq(machine.user_id, requesterId)))
      .unionAll(sharedMachine)
      .limit(1);

    return row ? toStoredMachine(row) : null;
  }

  async deleteForUser(userId: number, machineId: string): Promise<void> {
    await this.database
      .delete(machine)
      .where(and(eq(machine.user_id, userId), eq(machine.machine_id, machineId)));
  }

  async deleteAllForUser(userId: number): Promise<void> {
    await this.database.delete(machine).where(eq(machine.user_id, userId));
  }
}

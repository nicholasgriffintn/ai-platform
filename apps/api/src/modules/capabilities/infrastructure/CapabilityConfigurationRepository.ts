import type { AssistantCapabilityKind, ProjectCapabilityKind } from "@ngriffin_uk/polychat-schemas";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { parseJsonRecord } from "@ngriffin_uk/polychat-utility-server/json";
import { and, eq, sql, asc } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { scopedConfiguration } from "~/infrastructure/database/schema";
import { excluded, requiredColumn, typedColumn } from "~/infrastructure/database/sql";

const capabilityConfigurationColumns = {
  id: sql<
    CapabilityConfigurationRow["id"]
  >`COALESCE(${scopedConfiguration.configuration_id}, ${scopedConfiguration.id})`,
  scope_type: typedColumn<CapabilityConfigurationRow["scope_type"]>(scopedConfiguration.scope_type),
  scope_id: requiredColumn(scopedConfiguration.scope_id),
  capability_kind: typedColumn<CapabilityConfigurationRow["capability_kind"]>(
    scopedConfiguration.target_kind,
  ),
  capability_id: requiredColumn(scopedConfiguration.target_id),
  configuration: typedColumn<CapabilityConfigurationRow["configuration"]>(
    scopedConfiguration.payload,
  ),
  created_at: sql<
    CapabilityConfigurationRow["created_at"]
  >`COALESCE(${scopedConfiguration.configuration_created_at}, ${scopedConfiguration.created_at})`,
  updated_at: scopedConfiguration.updated_at,
};

export type CapabilityConfigurationScope =
  | { type: "user"; id: number }
  | { type: "project"; id: string };

export type CapabilityConfigurationKind =
  | AssistantCapabilityKind
  | ProjectCapabilityKind
  | "knowledge";

export interface CapabilityConfigurationRow {
  id: string;
  scope_type: CapabilityConfigurationScope["type"];
  scope_id: string;
  capability_kind: CapabilityConfigurationKind;
  capability_id: string;
  configuration: string;
  created_at: string;
  updated_at: string | null;
  configuration_revision?: number;
}

export interface CapabilityConfigurationRecord {
  id: string;
  scope: CapabilityConfigurationScope;
  capabilityKind: CapabilityConfigurationKind;
  capabilityId: string;
  configuration: Record<string, unknown>;
  createdAt: string;
  updatedAt: string | null;
}

export interface SaveCapabilityConfigurationParams {
  scope: CapabilityConfigurationScope;
  capabilityKind: CapabilityConfigurationKind;
  capabilityId: string;
  configuration: Record<string, unknown>;
}

export interface CapabilityConfigurationInsertValues {
  id: string;
  user_id: number | null;
  project_id: string | null;
  target_kind: CapabilityConfigurationKind;
  target_id: string;
  payload: Record<string, unknown>;
}

export function buildCapabilityConfigurationValues(
  params: SaveCapabilityConfigurationParams,
): CapabilityConfigurationInsertValues {
  return {
    id: generateId(),
    user_id: params.scope.type === "user" ? params.scope.id : null,
    project_id: params.scope.type === "project" ? params.scope.id : null,
    target_kind: params.capabilityKind,
    target_id: params.capabilityId,
    payload: params.configuration,
  };
}

function formatScope(row: CapabilityConfigurationRow): CapabilityConfigurationScope {
  if (row.scope_type === "project" && row.scope_id) {
    return { type: "project", id: row.scope_id };
  }

  if (row.scope_type === "user") {
    const userId = Number(row.scope_id);

    if (Number.isSafeInteger(userId) && userId > 0) {
      return { type: "user", id: userId };
    }
  }

  throw new AssistantError(
    "Stored capability configuration has an invalid scope",
    ErrorType.DATABASE_ERROR,
    500,
  );
}

function formatConfiguration(row: CapabilityConfigurationRow): CapabilityConfigurationRecord {
  return {
    id: row.id,
    scope: formatScope(row),
    capabilityKind: row.capability_kind,
    capabilityId: row.capability_id,
    configuration: parseJsonRecord(row.configuration),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class CapabilityConfigurationRepository extends BaseRepository {
  async getVersioned(params: Omit<SaveCapabilityConfigurationParams, "configuration">): Promise<{
    configuration: Record<string, unknown>;
    revision: number;
    updatedAt: string | null;
  } | null> {
    const row = await this.database
      .select({
        ...capabilityConfigurationColumns,
        configuration_revision: scopedConfiguration.configuration_revision,
      })
      .from(scopedConfiguration)
      .where(
        and(
          eq(scopedConfiguration.kind, "capability"),
          eq(scopedConfiguration.scope_type, params.scope.type),
          eq(scopedConfiguration.scope_id, String(params.scope.id)),
          eq(scopedConfiguration.target_kind, params.capabilityKind),
          eq(scopedConfiguration.target_id, params.capabilityId),
        ),
      )
      .get();

    if (!row) {
      return null;
    }

    const revision = row.configuration_revision ?? 0;

    if (!Number.isSafeInteger(revision) || revision < 0) {
      throw new AssistantError("Invalid configuration revision", ErrorType.DATABASE_ERROR, 500);
    }

    return {
      configuration: parseJsonRecord(row.configuration),
      revision,
      updatedAt: row.updated_at,
    };
  }

  async saveVersioned(
    params: SaveCapabilityConfigurationParams & { expectedRevision: number },
  ): Promise<boolean> {
    const insert = buildCapabilityConfigurationValues(params);
    const row =
      params.expectedRevision === 0
        ? await this.database
            .insert(scopedConfiguration)
            .values({
              kind: "capability",
              id: insert.id,
              user_id: insert.user_id,
              project_id: insert.project_id,
              target_kind: insert.target_kind,
              target_id: insert.target_id,
              payload: insert.payload,
              configuration_revision: 1,
              updated_at: new Date().toISOString(),
            })
            .onConflictDoUpdate({
              target: [
                scopedConfiguration.scope_type,
                scopedConfiguration.scope_id,
                scopedConfiguration.target_kind,
                scopedConfiguration.target_id,
              ],
              targetWhere: sql`kind = 'capability'`,
              set: {
                payload: excluded(scopedConfiguration.payload),
                configuration_revision: 1,
                updated_at: excluded(scopedConfiguration.updated_at),
              },
              setWhere: eq(scopedConfiguration.configuration_revision, 0),
            })
            .returning({ id: scopedConfiguration.id })
            .get()
        : await this.database
            .update(scopedConfiguration)
            .set({
              payload: insert.payload,
              configuration_revision: sql`${params.expectedRevision} + 1`,
              updated_at: new Date().toISOString(),
            })
            .where(
              and(
                eq(scopedConfiguration.kind, "capability"),
                eq(scopedConfiguration.scope_type, params.scope.type),
                eq(scopedConfiguration.scope_id, String(params.scope.id)),
                eq(scopedConfiguration.target_kind, params.capabilityKind),
                eq(scopedConfiguration.target_id, params.capabilityId),
                eq(scopedConfiguration.configuration_revision, params.expectedRevision),
              ),
            )
            .returning({ id: scopedConfiguration.id })
            .get();

    return Boolean(row);
  }

  async list(
    scope: CapabilityConfigurationScope,
    capabilityKind?: CapabilityConfigurationKind,
  ): Promise<CapabilityConfigurationRecord[]> {
    const rows = await this.database
      .select(capabilityConfigurationColumns)
      .from(scopedConfiguration)
      .where(
        and(
          eq(scopedConfiguration.kind, "capability"),
          eq(scopedConfiguration.scope_type, scope.type),
          eq(scopedConfiguration.scope_id, String(scope.id)),
          capabilityKind ? eq(scopedConfiguration.target_kind, capabilityKind) : undefined,
        ),
      )
      .orderBy(asc(capabilityConfigurationColumns.created_at));

    return rows.map(formatConfiguration);
  }

  async save(params: SaveCapabilityConfigurationParams): Promise<CapabilityConfigurationRecord> {
    const insert = buildCapabilityConfigurationValues(params);
    const row = await this.database
      .insert(scopedConfiguration)
      .values({ kind: "capability", ...insert, configuration_id: insert.id })
      .onConflictDoUpdate({
        target: [
          scopedConfiguration.scope_type,
          scopedConfiguration.scope_id,
          scopedConfiguration.target_kind,
          scopedConfiguration.target_id,
        ],
        targetWhere: sql`kind = 'capability'`,
        set: {
          payload: excluded(scopedConfiguration.payload),
          configuration_id: sql`COALESCE(${scopedConfiguration.configuration_id},
            ${excluded(scopedConfiguration.configuration_id)})`,
        },
      })
      .returning(capabilityConfigurationColumns)
      .get();

    if (!row) {
      throw new AssistantError(
        "Failed to save capability configuration",
        ErrorType.DATABASE_ERROR,
        500,
      );
    }

    return formatConfiguration(row);
  }
}

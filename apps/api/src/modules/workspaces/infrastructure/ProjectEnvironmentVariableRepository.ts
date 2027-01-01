import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { and, asc, eq, inArray, sql } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { scopedConfiguration } from "~/infrastructure/database/schema";
import { excluded, requiredColumn } from "~/infrastructure/database/sql";
import { openSecret, sealSecret } from "~/infrastructure/secret-envelope";

export interface ProjectEnvironmentVariableMetadata {
  name: string;
  isSet: true;
  updatedAt: string;
}

function environmentScope(projectId: string) {
  return and(
    eq(scopedConfiguration.kind, "environment"),
    eq(scopedConfiguration.project_id, projectId),
  );
}

export class ProjectEnvironmentVariableRepository extends BaseRepository {
  async list(projectId: string): Promise<ProjectEnvironmentVariableMetadata[]> {
    const rows = await this.database
      .select({
        name: requiredColumn(scopedConfiguration.target_id),
        updated_at: scopedConfiguration.updated_at,
      })
      .from(scopedConfiguration)
      .where(environmentScope(projectId))
      .orderBy(asc(scopedConfiguration.target_id));

    return rows.map((row) => ({ name: row.name, isSet: true, updatedAt: row.updated_at ?? "" }));
  }

  async values(projectId: string, names: readonly string[]): Promise<Record<string, string>> {
    const rows = await this.selectInChunks(names, (chunk) =>
      this.database
        .select({
          name: requiredColumn(scopedConfiguration.target_id),
          encrypted_value: requiredColumn(scopedConfiguration.encrypted_value),
        })
        .from(scopedConfiguration)
        .where(and(environmentScope(projectId), inArray(scopedConfiguration.target_id, chunk))),
    );
    const values: Record<string, string> = {};

    for (const row of rows) {
      values[row.name] = await openSecret(this.env, row.encrypted_value);
    }

    return values;
  }

  async set(projectId: string, name: string, value: string): Promise<void> {
    await this.database
      .insert(scopedConfiguration)
      .values({
        kind: "environment",
        id: generateId(),
        project_id: projectId,
        target_id: name,
        encrypted_value: await sealSecret(this.env, value),
      })
      .onConflictDoUpdate({
        target: [scopedConfiguration.project_id, scopedConfiguration.target_id],
        targetWhere: sql`kind = 'environment'`,
        set: { encrypted_value: excluded(scopedConfiguration.encrypted_value) },
      });
  }

  async clear(projectId: string, name: string): Promise<boolean> {
    const result = await this.database
      .delete(scopedConfiguration)
      .where(and(environmentScope(projectId), eq(scopedConfiguration.target_id, name)));

    return result.meta.changes > 0;
  }
}

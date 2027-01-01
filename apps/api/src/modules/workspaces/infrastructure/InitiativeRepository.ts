import { generateId, hasDefinedValue } from "@ngriffin_uk/polychat-utility-core";
import { and, asc, count, eq, ne, sql } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import {
  type InitiativeRow,
  initiative,
  project,
  projectTask,
} from "~/infrastructure/database/schema";
import { keepValue } from "~/infrastructure/database/sql";

export type InitiativeChanges = Partial<
  Pick<
    typeof initiative.$inferInsert,
    "name" | "description" | "status" | "target_date" | "owner_teammate_id"
  >
>;

export class InitiativeRepository extends BaseRepository {
  async listForWorkspace(workspaceId: string): Promise<InitiativeRow[]> {
    return this.database
      .select()
      .from(initiative)
      .where(eq(initiative.workspace_id, workspaceId))
      .orderBy(asc(initiative.position), asc(initiative.created_at));
  }

  async getById(initiativeId: string): Promise<InitiativeRow | null> {
    return (
      (await this.database
        .select()
        .from(initiative)
        .where(eq(initiative.id, initiativeId))
        .get()) ?? null
    );
  }

  async create(params: {
    workspaceId: string;
    name: string;
    description: string;
    status: InitiativeRow["status"];
    targetDate: string | null;
    ownerTeammateId: string | null;
  }): Promise<InitiativeRow> {
    const row =
      (await this.database
        .insert(initiative)
        .values({
          id: generateId(),
          workspace_id: params.workspaceId,
          name: params.name,
          description: params.description,
          status: params.status,
          target_date: params.targetDate,
          owner_teammate_id: params.ownerTeammateId,
          position: sql`COALESCE(${this.database
            .select({ max: sql<number>`MAX(${initiative.position})` })
            .from(initiative)
            .where(eq(initiative.workspace_id, params.workspaceId))}, 0) + 1`,
        })
        .returning()
        .get()) ?? null;

    if (!row) {
      throw new Error("Failed to create the initiative");
    }

    return row;
  }

  async update(initiativeId: string, updates: InitiativeChanges): Promise<void> {
    if (!hasDefinedValue(updates)) {
      return;
    }

    await this.database.update(initiative).set(updates).where(eq(initiative.id, initiativeId));
  }

  async delete(initiativeId: string): Promise<void> {
    await this.database.batch([
      this.database
        .update(project)
        .set({ initiative_id: null, updated_at: keepValue(project.updated_at) })
        .where(eq(project.initiative_id, initiativeId)),
      this.database.delete(initiative).where(eq(initiative.id, initiativeId)),
    ]);
  }

  async setProjects(
    workspaceId: string,
    initiativeId: string,
    projectIds: string[],
  ): Promise<void> {
    await this.executeStatements([
      this.database
        .update(project)
        .set({ initiative_id: null, updated_at: keepValue(project.updated_at) })
        .where(and(eq(project.workspace_id, workspaceId), eq(project.initiative_id, initiativeId))),
      ...projectIds.map((projectId) =>
        this.database
          .update(project)
          .set({ initiative_id: initiativeId, updated_at: keepValue(project.updated_at) })
          .where(and(eq(project.workspace_id, workspaceId), eq(project.id, projectId))),
      ),
    ]);
  }

  async summariseProgress(
    workspaceId: string,
  ): Promise<{ project_id: string; done: number; total: number }[]> {
    return this.database
      .select({
        project_id: projectTask.project_id,
        done: sql<number>`SUM(CASE WHEN ${projectTask.status} = 'done' THEN 1 ELSE 0 END)`,
        total: count(),
      })
      .from(projectTask)
      .where(
        and(
          eq(projectTask.workspace_id, workspaceId),
          eq(projectTask.kind, "task"),
          ne(projectTask.status, "cancelled"),
        ),
      )
      .groupBy(projectTask.project_id);
  }
}

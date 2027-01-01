import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { and, desc, eq, getTableColumns, like, lt } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { workspaceAuditRecord } from "~/infrastructure/database/schema";
import { typedColumn } from "~/infrastructure/database/sql";

export type WorkspaceAuditRecordRow = Omit<typeof workspaceAuditRecord.$inferSelect, "metadata"> & {
  metadata: string;
};

const auditRecordColumns = {
  ...getTableColumns(workspaceAuditRecord),
  metadata: typedColumn<string>(workspaceAuditRecord.metadata),
};

export interface CreateWorkspaceAuditRecordInput {
  workspaceId: string;
  actorUserId?: number | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
}

export interface WorkspaceAuditRecordInsertValues {
  id: string;
  workspace_id: string;
  actor_user_id: number | null;
  action: string;
  target_type: string;
  target_id: string | null;
  metadata: Record<string, unknown>;
}

export function buildWorkspaceAuditRecordValues(
  input: CreateWorkspaceAuditRecordInput,
): WorkspaceAuditRecordInsertValues {
  return {
    id: generateId(),
    workspace_id: input.workspaceId,
    actor_user_id: input.actorUserId ?? null,
    action: input.action,
    target_type: input.targetType,
    target_id: input.targetId ?? null,
    metadata: input.metadata ?? {},
  };
}

export class AuditRepository extends BaseRepository {
  async createRecord(input: CreateWorkspaceAuditRecordInput): Promise<void> {
    await this.prepareRecord(input);
  }

  prepareRecord(input: CreateWorkspaceAuditRecordInput) {
    return this.database
      .insert(workspaceAuditRecord)
      .values(buildWorkspaceAuditRecordValues(input));
  }

  async listRecords(
    workspaceId: string,
    options: { limit: number; after?: string },
  ): Promise<WorkspaceAuditRecordRow[]> {
    return this.database
      .select(auditRecordColumns)
      .from(workspaceAuditRecord)
      .where(
        and(
          eq(workspaceAuditRecord.workspace_id, workspaceId),
          options.after ? lt(workspaceAuditRecord.created_at, options.after) : undefined,
        ),
      )
      .orderBy(desc(workspaceAuditRecord.created_at), desc(workspaceAuditRecord.id))
      .limit(options.limit);
  }

  async lastActionAt(input: {
    workspaceId: string;
    targetType: string;
    targetId: string;
    action: string;
  }): Promise<string | null> {
    const [record] = await this.database
      .select({ created_at: workspaceAuditRecord.created_at })
      .from(workspaceAuditRecord)
      .where(
        and(
          eq(workspaceAuditRecord.workspace_id, input.workspaceId),
          eq(workspaceAuditRecord.target_type, input.targetType),
          eq(workspaceAuditRecord.target_id, input.targetId),
          eq(workspaceAuditRecord.action, input.action),
        ),
      )
      .orderBy(desc(workspaceAuditRecord.created_at))
      .limit(1);

    return record?.created_at ?? null;
  }

  async listModelRecords(
    workspaceId: string,
    filters: { targetType?: string; targetId?: string; limit: number },
  ): Promise<WorkspaceAuditRecordRow[]> {
    return this.database
      .select(auditRecordColumns)
      .from(workspaceAuditRecord)
      .where(
        and(
          eq(workspaceAuditRecord.workspace_id, workspaceId),
          like(workspaceAuditRecord.target_type, "model_%"),
          filters.targetType ? eq(workspaceAuditRecord.target_type, filters.targetType) : undefined,
          filters.targetId ? eq(workspaceAuditRecord.target_id, filters.targetId) : undefined,
        ),
      )
      .orderBy(desc(workspaceAuditRecord.created_at), desc(workspaceAuditRecord.id))
      .limit(filters.limit);
  }
}

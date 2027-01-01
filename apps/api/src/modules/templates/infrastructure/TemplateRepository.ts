import { templateKindSchema, type TemplateKind } from "@ngriffin_uk/polychat-schemas";
import { generateId, hasDefinedValue } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { template as templateTable } from "~/infrastructure/database/schema";
import { templateColumns } from "~/infrastructure/database/templateStorage";

const TEMPLATE_KINDS = templateKindSchema.options;

export interface TemplateRecord {
  id: string;
  created_by_user_id: number;
  workspace_id: string | null;
  project_id: string | null;
  kind: TemplateKind;
  capability_id: string | null;
  name: string;
  description: string;
  configuration: string;
  status: "active" | "paused" | "archived";
  created_at: string;
  updated_at: string;
}

export class TemplateRepository extends BaseRepository {
  async createTemplate(input: {
    createdByUserId: number;
    workspaceId?: string | null;
    projectId?: string | null;
    kind: TemplateRecord["kind"];
    capabilityId?: string | null;
    name: string;
    description?: string;
    configuration?: object;
    status?: TemplateRecord["status"];
  }): Promise<TemplateRecord> {
    const template =
      (await this.database
        .insert(templateTable)
        .values({
          id: generateId(),
          created_by_user_id: input.createdByUserId,
          workspace_id: input.workspaceId ?? null,
          project_id: input.projectId ?? null,
          kind: input.kind,
          capability_id: input.capabilityId ?? null,
          name: input.name,
          description: input.description ?? "",
          configuration: { ...input.configuration },
          status: input.status ?? "active",
        })
        .returning(templateColumns)
        .get()) ?? null;

    if (!template) {
      throw new AssistantError("Failed to create template", ErrorType.DATABASE_ERROR);
    }

    return template;
  }

  async getTemplateById(templateId: string): Promise<TemplateRecord | null> {
    return (
      (await this.database
        .select(templateColumns)
        .from(templateTable)
        .where(and(eq(templateTable.id, templateId), inArray(templateTable.kind, TEMPLATE_KINDS)))
        .get()) ?? null
    );
  }

  async getPersonalTemplate(
    userId: number,
    kind: TemplateRecord["kind"],
    capabilityId: string,
  ): Promise<TemplateRecord | null> {
    return (
      (await this.database
        .select(templateColumns)
        .from(templateTable)
        .where(
          and(
            eq(templateTable.created_by_user_id, userId),
            isNull(templateTable.workspace_id),
            isNull(templateTable.project_id),
            eq(templateTable.kind, kind),
            eq(templateTable.capability_id, capabilityId),
          ),
        )
        .get()) ?? null
    );
  }

  async getProjectTemplate(
    userId: number,
    projectId: string,
    kind: TemplateRecord["kind"],
    capabilityId: string,
  ): Promise<TemplateRecord | null> {
    return (
      (await this.database
        .select(templateColumns)
        .from(templateTable)
        .where(
          and(
            eq(templateTable.created_by_user_id, userId),
            isNull(templateTable.workspace_id),
            eq(templateTable.project_id, projectId),
            eq(templateTable.kind, kind),
            eq(templateTable.capability_id, capabilityId),
          ),
        )
        .get()) ?? null
    );
  }

  async listPersonalTemplates(
    userId: number,
    kind?: TemplateRecord["kind"],
  ): Promise<TemplateRecord[]> {
    return this.database
      .select(templateColumns)
      .from(templateTable)
      .where(
        and(
          eq(templateTable.created_by_user_id, userId),
          isNull(templateTable.workspace_id),
          isNull(templateTable.project_id),
          inArray(templateTable.kind, kind ? [kind] : TEMPLATE_KINDS),
        ),
      )
      .orderBy(desc(templateTable.updated_at), desc(templateTable.created_at));
  }

  async listProjectTemplates(
    projectId: string,
    kind?: TemplateRecord["kind"],
  ): Promise<TemplateRecord[]> {
    return this.database
      .select(templateColumns)
      .from(templateTable)
      .where(
        and(
          eq(templateTable.project_id, projectId),
          inArray(templateTable.kind, kind ? [kind] : TEMPLATE_KINDS),
        ),
      )
      .orderBy(desc(templateTable.updated_at), desc(templateTable.created_at));
  }

  async listTemplatesByKind(kind: TemplateRecord["kind"]): Promise<TemplateRecord[]> {
    return this.database
      .select(templateColumns)
      .from(templateTable)
      .where(eq(templateTable.kind, kind))
      .orderBy(desc(templateTable.updated_at), desc(templateTable.created_at));
  }

  async listWorkspaceTemplates(
    workspaceId: string,
    kind?: TemplateRecord["kind"],
  ): Promise<TemplateRecord[]> {
    return this.database
      .select(templateColumns)
      .from(templateTable)
      .where(
        and(
          eq(templateTable.workspace_id, workspaceId),
          inArray(templateTable.kind, kind ? [kind] : TEMPLATE_KINDS),
        ),
      )
      .orderBy(desc(templateTable.updated_at), desc(templateTable.created_at));
  }

  async updateTemplate(
    templateId: string,
    updates: {
      name?: string;
      description?: string;
      capabilityId?: string;
      configuration?: object;
      status?: TemplateRecord["status"];
    },
  ): Promise<TemplateRecord | null> {
    const { capabilityId, configuration, ...rest } = updates;
    const changes = {
      ...rest,
      capability_id: capabilityId,
      configuration: configuration ? { ...configuration } : undefined,
    };

    if (hasDefinedValue(changes)) {
      await this.database
        .update(templateTable)
        .set(changes)
        .where(and(eq(templateTable.id, templateId), inArray(templateTable.kind, TEMPLATE_KINDS)));
    }

    return this.getTemplateById(templateId);
  }

  async deleteTemplate(templateId: string): Promise<void> {
    await this.database
      .delete(templateTable)
      .where(and(eq(templateTable.id, templateId), inArray(templateTable.kind, TEMPLATE_KINDS)));
  }
}

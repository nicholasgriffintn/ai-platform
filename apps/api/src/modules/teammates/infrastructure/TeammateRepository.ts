import type {
  TeammateFewShotExample,
  TeammateMcpServer,
  AgentMode,
  TeammateOwnerScopeType,
  TeammateKind,
} from "@ngriffin_uk/polychat-schemas";
import {
  PLATFORM_TEAMMATE_AUTHOR_USER_ID,
  PLATFORM_TEAMMATE_SCOPE_ID,
  POLY_TEAMMATE_ID,
} from "@ngriffin_uk/polychat-schemas";
import { generateId, hasDefinedValue } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { and, asc, desc, eq, inArray, isNull, ne, or } from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import {
  type Teammate,
  conversation,
  resource,
  teammateContext,
  teammates,
} from "~/infrastructure/database/schema";
import { currentTimestamp, excluded } from "~/infrastructure/database/sql";
import { teammateColumns } from "~/infrastructure/database/teammateStorage";

export interface CreateTeammateRecord {
  userId: number;
  ownerScopeType: TeammateOwnerScopeType;
  ownerScopeId: string;
  derivedFromTeammateId?: string | null;
  kind?: TeammateKind;
  workspaceDefault?: boolean;
  name: string;
  description: string;
  avatarUrl: string | null;
  characterId?: string | null;
  servers?: TeammateMcpServer[];
  model?: string | null;
  temperature?: number | null;
  maxSteps?: number | null;
  systemPrompt?: string | null;
  fewShotExamples?: TeammateFewShotExample[] | null;
  enabledTools?: string[] | null;
  skillIds?: string[] | null;
  mode?: AgentMode | null;
}

export interface PlatformTeammateRecord {
  id: string;
  kind: TeammateKind;
  name: string;
  description: string;
  avatarUrl: string | null;
  servers: TeammateMcpServer[];
  model: string | null;
  temperature: number | null;
  maxSteps: number | null;
  systemPrompt: string;
  fewShotExamples: TeammateFewShotExample[] | null;
  enabledTools: string[] | null;
  skillIds: string[] | null;
  mode: AgentMode | null;
}

export class TeammateRepository extends BaseRepository {
  public async createTeammate(record: CreateTeammateRecord): Promise<Teammate> {
    const id = generateId();

    const created =
      (await this.database
        .insert(teammates)
        .values({
          id,
          user_id: record.userId,
          owner_scope_type: record.ownerScopeType,
          owner_scope_id: record.ownerScopeId,
          derived_from_teammate_id: record.derivedFromTeammateId ?? null,
          kind: record.kind ?? "colleague",
          workspace_default: record.workspaceDefault ?? false,
          name: record.name,
          description: record.description,
          avatar_url: record.avatarUrl ?? null,
          character_id: record.characterId ?? null,
          servers: record.servers ?? null,
          model: record.model ?? null,
          temperature: record.temperature?.toString() ?? null,
          max_steps: record.maxSteps ?? null,
          system_prompt: record.systemPrompt ?? null,
          few_shot_examples: record.fewShotExamples ?? null,
          enabled_tools: record.enabledTools ?? null,
          skill_ids: record.skillIds ?? null,
          mode: record.mode ?? null,
        })
        .returning(teammateColumns)
        .get()) ?? null;

    if (!created) {
      throw new AssistantError("Failed to insert teammate", ErrorType.INTERNAL_ERROR);
    }

    return created;
  }

  public async getTeammatesForScopes(userId: number, workspaceIds: string[]): Promise<Teammate[]> {
    const uniqueWorkspaceIds = [...new Set(workspaceIds)];

    return this.database
      .select(teammateColumns)
      .from(teammates)
      .where(
        or(
          and(eq(teammates.owner_scope_type, "user"), eq(teammates.owner_scope_id, String(userId))),
          and(
            eq(teammates.owner_scope_type, "workspace"),
            inArray(teammates.owner_scope_id, uniqueWorkspaceIds),
          ),
          and(eq(teammates.owner_scope_type, "platform"), ne(teammates.id, POLY_TEAMMATE_ID)),
        ),
      )
      .orderBy(desc(teammates.created_at));
  }

  public async listPlatformTeammates(): Promise<Teammate[]> {
    return this.database
      .select(teammateColumns)
      .from(teammates)
      .where(eq(teammates.owner_scope_type, "platform"))
      .orderBy(asc(teammates.id));
  }

  public async upsertPlatformTeammates(records: PlatformTeammateRecord[]): Promise<void> {
    if (records.length === 0) {
      return;
    }

    const statements = records.map((record) =>
      this.database
        .insert(teammates)
        .values({
          id: record.id,
          user_id: PLATFORM_TEAMMATE_AUTHOR_USER_ID,
          owner_scope_type: "platform",
          owner_scope_id: PLATFORM_TEAMMATE_SCOPE_ID,
          derived_from_teammate_id: null,
          kind: record.kind,
          workspace_default: false,
          name: record.name,
          description: record.description,
          avatar_url: record.avatarUrl,
          servers: record.servers,
          model: record.model,
          temperature: record.temperature?.toString() ?? null,
          max_steps: record.maxSteps,
          system_prompt: record.systemPrompt,
          few_shot_examples: record.fewShotExamples ?? null,
          enabled_tools: record.enabledTools ?? null,
          skill_ids: record.skillIds ?? null,
          mode: record.mode,
          created_at: currentTimestamp,
          updated_at: currentTimestamp,
        })
        .onConflictDoUpdate({
          target: teammates.id,
          set: {
            kind: excluded(teammates.kind),
            name: excluded(teammates.name),
            description: excluded(teammates.description),
            avatar_url: excluded(teammates.avatar_url),
            servers: excluded(teammates.servers),
            model: excluded(teammates.model),
            temperature: excluded(teammates.temperature),
            max_steps: excluded(teammates.max_steps),
            system_prompt: excluded(teammates.system_prompt),
            few_shot_examples: excluded(teammates.few_shot_examples),
            enabled_tools: excluded(teammates.enabled_tools),
            skill_ids: excluded(teammates.skill_ids),
            mode: excluded(teammates.mode),
          },
          setWhere: eq(teammates.owner_scope_type, "platform"),
        }),
    );

    await this.executeStatements(statements);
  }

  public async listWorkspaceDefaults(workspaceId: string): Promise<Teammate[]> {
    return this.database
      .select(teammateColumns)
      .from(teammates)
      .where(
        and(
          eq(teammates.owner_scope_type, "workspace"),
          eq(teammates.owner_scope_id, workspaceId),
          eq(teammates.workspace_default, true),
        ),
      )
      .orderBy(desc(teammates.created_at));
  }

  public async listForWorkspace(workspaceId: string): Promise<Teammate[]> {
    return this.database
      .select(teammateColumns)
      .from(teammates)
      .where(
        and(eq(teammates.owner_scope_type, "workspace"), eq(teammates.owner_scope_id, workspaceId)),
      )
      .orderBy(asc(teammates.created_at));
  }

  public async getTeammatesByIds(teammateIds: string[]): Promise<Teammate[]> {
    const uniqueIds = [...new Set(teammateIds)];

    if (uniqueIds.length === 0) {
      return [];
    }

    return this.database
      .select(teammateColumns)
      .from(teammates)
      .where(inArray(teammates.id, uniqueIds))
      .orderBy(desc(teammates.created_at));
  }

  public async getTeammateById(teammateId: string): Promise<Teammate | null> {
    return (
      (await this.database
        .select(teammateColumns)
        .from(teammates)
        .where(eq(teammates.id, teammateId))
        .get()) ?? null
    );
  }

  public async updateTeammate(
    teammateId: string,
    data: Partial<{
      name: string;
      description: string;
      avatar_url: string | null;
      character_id: string | null;
      servers: TeammateMcpServer[];
      model: string;
      temperature: number | null;
      max_steps: number;
      system_prompt: string;
      few_shot_examples: TeammateFewShotExample[];
      enabled_tools: string[];
      skill_ids: string[];
      mode: AgentMode | null;
      kind: TeammateKind;
      workspace_default: boolean;
    }>,
  ): Promise<void> {
    if (!hasDefinedValue(data)) {
      return;
    }

    const { temperature, ...changes } = data;

    await this.database
      .update(teammates)
      .set({
        ...changes,
        temperature: typeof temperature === "number" ? temperature.toString() : temperature,
      })
      .where(eq(teammates.id, teammateId));
  }

  public async deleteTeammate(teammateId: string): Promise<void> {
    await this.database.batch([
      this.database
        .update(resource)
        .set({ deleted_at: currentTimestamp })
        .where(
          and(
            eq(resource.resource_type, "memory"),
            inArray(
              resource.id,
              this.database
                .select({ memory_document_id: teammateContext.memory_document_id })
                .from(teammateContext)
                .where(eq(teammateContext.teammate_id, teammateId)),
            ),
            isNull(resource.deleted_at),
          ),
        ),
      this.database
        .delete(conversation)
        .where(
          inArray(
            conversation.id,
            this.database
              .select({ home_conversation_id: teammateContext.home_conversation_id })
              .from(teammateContext)
              .where(eq(teammateContext.teammate_id, teammateId)),
          ),
        ),
      this.database.delete(teammates).where(eq(teammates.id, teammateId)),
    ]);
  }
}

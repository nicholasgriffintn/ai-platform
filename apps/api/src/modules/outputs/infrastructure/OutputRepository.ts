import type {
  OutputProvenance,
  OutputRevisionOperation,
  OutputSensitivity,
  OutputStatus,
} from "@ngriffin_uk/polychat-schemas";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import {
  and,
  asc,
  desc,
  eq,
  exists,
  getTableColumns,
  inArray,
  isNotNull,
  isNull,
  notExists,
  or,
  sql,
  notInArray,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import { KVCache } from "~/infrastructure/cache";
import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { resourceScope, outputColumns } from "~/infrastructure/database/resource-storage";
import {
  conversation,
  project,
  resource,
  resourceGrant,
  resourceLink,
  resourceRevision,
  workspaceAuditRecord,
} from "~/infrastructure/database/schema";
import {
  keepValue,
  requiredColumn,
  typedColumn,
  isInList,
  precedes,
} from "~/infrastructure/database/sql";
import { isOutputDeletionPending } from "~/modules/outputs/application/deletion";
import {
  addOutputProvenanceSources,
  createOutputProvenance,
  parseOutputProvenance,
} from "~/modules/outputs/application/provenance";
import { publishResourceEvent } from "~/modules/sync/application/resource-events";
import type { IEnv } from "~/types";

import { publishOutputChanged } from "../application/sync-events";

const parent = alias(resource, "parent");

const outputShareColumns = {
  ...getTableColumns(resourceGrant),
  output_id: requiredColumn(resourceGrant.output_id),
  token_hash: requiredColumn(resourceGrant.token_hash),
  permission: requiredColumn(resourceGrant.permission),
  created_by_user_id: requiredColumn(resourceGrant.created_by_user_id),
};

const outputRevisionColumns = {
  ...getTableColumns(resourceRevision),
  output_id: requiredColumn(resourceRevision.output_id),
  title: requiredColumn(resourceRevision.title),
  status: requiredColumn(resourceRevision.status),
  sensitivity: requiredColumn(resourceRevision.sensitivity),
  created_by_user_id: requiredColumn(resourceRevision.created_by_user_id),
  content: typedColumn<OutputRevisionRecord["content"]>(resourceRevision.content),
};

export interface OutputRecord {
  id: string;
  created_by_user_id: number;
  project_id: string | null;
  conversation_id: string | null;
  parent_output_id: string | null;
  capability_id: string;
  group_id: string | null;
  collection_id: string | null;
  kind: string;
  title: string;
  status: OutputStatus;
  sensitivity: OutputSensitivity;
  content: string;
  storage_key: string | null;
  mime_type: string | null;
  filename: string | null;
  byte_size: number | null;
  revision: number;
  provenance_json?: string | null;
  revision_created_by_user_id?: number | null;
  revision_created_at?: string | null;
  revision_operation?: OutputRevisionOperation | null;
  restored_from_revision?: number | null;
  created_at: string;
  updated_at: string | null;
}

export interface OutputGroupSummary {
  id: string;
  group_id: string;
}

export interface CreateOutputRecord {
  id?: string;
  createdByUserId: number;
  projectId?: string | null;
  conversationId?: string | null;
  parentOutputId?: string | null;
  capabilityId: string;
  groupId?: string | null;
  collectionId?: string | null;
  kind: string;
  title: string;
  status?: OutputStatus;
  sensitivity?: OutputSensitivity;
  content?: unknown;
  storageKey?: string | null;
  mimeType?: string | null;
  filename?: string | null;
  byteSize?: number | null;
  provenance?: OutputProvenance;
}

export interface UpdateOutputRecord {
  title?: string;
  status?: OutputStatus;
  sensitivity?: OutputSensitivity;
  content?: unknown;
  expectedRevision: number;
  updatedByUserId: number;
  operation?: Exclude<OutputRevisionOperation, "created">;
  restoredFromRevision?: number | null;
  keepRevision?: boolean;
}

export interface OutputAuditRecord {
  workspaceId: string;
  actorUserId: number;
  action: "output.created" | "output.updated" | "output.restored" | "output.deleted";
  outputId: string;
  metadata: Record<string, unknown>;
}

export interface OutputShareRecord {
  id: string;
  output_id: string;
  token_hash: string;
  permission: "view";
  created_by_user_id: number;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface OutputRevisionRecord {
  output_id: string;
  revision: number;
  title: string;
  status: OutputStatus;
  sensitivity: OutputSensitivity;
  content: string;
  provenance_json?: unknown;
  operation?: OutputRevisionOperation | null;
  restored_from_revision?: number | null;
  created_by_user_id: number;
  created_at: string;
}

interface OutputListOptions {
  kind?: string;
  limit?: number;
  after?: string;
  excludeCapabilityIds?: readonly string[];
  ungrouped?: boolean;
}

const OUTPUT_CACHE_TTL = 900;

const isOutput = eq(resource.resource_type, "output");
const isOutputRevision = eq(resourceRevision.resource_type, "output");
const provenanceRunId = sql`json_extract(${resource.provenance_json}, '$.run.id')`;

function isPersonalTo(userId: number): SQL | undefined {
  return and(eq(resource.created_by_user_id, userId), isNull(resource.project_id));
}

function isInGroup(
  groupId: string,
  options: { capabilityId?: string; kind?: string },
): SQL | undefined {
  return and(
    eq(resource.group_id, groupId),
    options.capabilityId === undefined
      ? undefined
      : eq(resource.capability_id, options.capabilityId),
    options.kind === undefined ? undefined : eq(resource.kind, options.kind),
  );
}

function withoutPendingDeletions(outputs: OutputRecord[]): OutputRecord[] {
  return outputs.filter((output) => !isOutputDeletionPending(output));
}

function serialiseContent(content: unknown): string {
  return typeof content === "string" ? content : JSON.stringify(content);
}

export class OutputRepository extends BaseRepository {
  private cache: KVCache | null = null;

  constructor(env: IEnv) {
    super(env);
    if (env.CACHE) {
      this.cache = new KVCache(env.CACHE, OUTPUT_CACHE_TTL);
    }
  }

  private prepareAudit(audit: OutputAuditRecord) {
    return this.database.insert(workspaceAuditRecord).values({
      id: generateId(),
      workspace_id: audit.workspaceId,
      actor_user_id: audit.actorUserId,
      action: audit.action,
      target_type: "output",
      target_id: audit.outputId,
      metadata: audit.metadata,
    });
  }

  async createOutput(input: CreateOutputRecord, audit?: OutputAuditRecord): Promise<OutputRecord> {
    const id = input.id ?? generateId();
    const provenance =
      input.provenance ?? createOutputProvenance({ origin: "unknown", completeness: "partial" });
    const revisionCreatedAt = new Date().toISOString();

    const insert = this.database.insert(resource).values({
      resource_type: "output",
      id,
      created_by_user_id: input.createdByUserId,
      ...resourceScope(input.createdByUserId, input.projectId),
      conversation_id: input.conversationId ?? null,
      parent_output_id: input.parentOutputId ?? null,
      capability_id: input.capabilityId,
      group_id: input.groupId ?? null,
      collection_id: input.collectionId ?? null,
      kind: input.kind,
      title: input.title,
      status: input.status ?? "ready",
      sensitivity: input.sensitivity ?? (input.projectId ? "internal" : "personal"),
      content: serialiseContent(input.content ?? {}),
      storage_key: input.storageKey ?? null,
      mime_type: input.mimeType ?? null,
      filename: input.filename ?? null,
      byte_size: input.byteSize ?? null,
      provenance_json: provenance,
      revision_created_by_user_id: input.createdByUserId,
      revision_created_at: revisionCreatedAt,
      revision_operation: "created",
      restored_from_revision: null,
    });

    await (audit ? this.database.batch([insert, this.prepareAudit(audit)]) : insert);

    await this.cache?.delete(KVCache.createKey("output", id));
    const output = await this.getOutput(id);

    if (!output) {
      throw new AssistantError("Failed to create output", ErrorType.DATABASE_ERROR);
    }

    await publishOutputChanged({ env: this.env }, output);

    return output;
  }

  async getOutputIncludingDeleting(outputId: string): Promise<OutputRecord | null> {
    const cacheKey = KVCache.createKey("output", outputId);

    if (this.cache) {
      return this.cache.cacheQuery(cacheKey, () => this.selectOne(eq(resource.id, outputId)), {
        ttl: OUTPUT_CACHE_TTL,
      });
    }

    return this.selectOne(eq(resource.id, outputId));
  }

  async getOutput(outputId: string): Promise<OutputRecord | null> {
    const output = await this.getOutputIncludingDeleting(outputId);

    return output && !isOutputDeletionPending(output) ? output : null;
  }

  async getOutputsByIds(outputIds: readonly string[]): Promise<OutputRecord[]> {
    const ids = [...new Set(outputIds)];

    if (ids.length === 0) {
      return [];
    }

    const outputs = await this.database
      .select(outputColumns)
      .from(resource)
      .where(and(isOutput, inArray(resource.id, ids)))
      .orderBy(asc(resource.created_at), asc(resource.id));

    return withoutPendingDeletions(outputs);
  }

  async getPersonalOutput(userId: number, outputId: string): Promise<OutputRecord | null> {
    const output = await this.selectOne(and(eq(resource.id, outputId), isPersonalTo(userId)));

    return output && !isOutputDeletionPending(output) ? output : null;
  }

  async getProjectOutput(projectId: string, outputId: string): Promise<OutputRecord | null> {
    const output = await this.selectOne(
      and(eq(resource.id, outputId), eq(resource.project_id, projectId)),
    );

    return output && !isOutputDeletionPending(output) ? output : null;
  }

  async getOutputByGroupId(groupId: string): Promise<OutputRecord | null> {
    const output = await this.selectOne(eq(resource.group_id, groupId));

    return output && !isOutputDeletionPending(output) ? output : null;
  }

  async getPersonalOutputByGroup(
    userId: number,
    groupId: string,
    kind?: string,
  ): Promise<OutputRecord | null> {
    const output = await this.selectOne(and(isPersonalTo(userId), isInGroup(groupId, { kind })));

    return output && !isOutputDeletionPending(output) ? output : null;
  }

  async getOutputByCapabilityAndGroup(
    capabilityId: string,
    groupId: string,
  ): Promise<OutputRecord | null> {
    const output = await this.selectOne(isInGroup(groupId, { capabilityId }));

    return output && !isOutputDeletionPending(output) ? output : null;
  }

  async listOutputDescendants(parentOutputId: string): Promise<OutputRecord[]> {
    const descendants = sql`(
      WITH RECURSIVE descendants(id) AS (
        SELECT id FROM resource WHERE resource_type = 'output' AND parent_output_id = ${parentOutputId}
        UNION ALL
        SELECT child.id FROM resource child
        INNER JOIN descendants ON child.parent_output_id = descendants.id
        WHERE child.resource_type = 'output'
      )
      SELECT id FROM descendants
    ) descendants`;

    return this.database
      .select(outputColumns)
      .from(descendants)
      .innerJoin(resource, and(isOutput, eq(resource.id, sql`descendants.id`)));
  }

  async listWorkspaceOutputRoots(workspaceId: string): Promise<OutputRecord[]> {
    return this.database
      .select(outputColumns)
      .from(resource)
      .innerJoin(project, eq(project.id, resource.project_id))
      .where(
        and(
          isOutput,
          eq(project.workspace_id, workspaceId),
          notExists(
            this.database
              .select({ found: sql`1` })
              .from(parent)
              .where(
                and(
                  eq(parent.resource_type, "output"),
                  eq(parent.id, resource.parent_output_id),
                  eq(parent.project_id, resource.project_id),
                ),
              ),
          ),
        ),
      )
      .orderBy(asc(resource.created_at));
  }

  async listPersonalOutputs(
    userId: number,
    capabilityId?: string,
    options: OutputListOptions = {},
  ): Promise<OutputRecord[]> {
    return this.listScopedOutputs(isPersonalTo(userId), capabilityId, options);
  }

  async listPersonalOutputGroups(
    userId: number,
    capabilityId: string,
    kind: string,
    limit: number,
  ): Promise<OutputGroupSummary[]> {
    return this.database
      .select({ id: resource.id, group_id: requiredColumn(resource.group_id) })
      .from(resource)
      .where(
        and(
          isOutput,
          eq(resource.created_by_user_id, userId),
          isNull(resource.project_id),
          eq(resource.capability_id, capabilityId),
          eq(resource.kind, kind),
          isNotNull(resource.group_id),
          sql`NOT (json_valid(${resource.content}) AND coalesce(json_extract(${resource.content},
            '$.deletionPending'), 0) = 1)`,
        ),
      )
      .orderBy(desc(sql`datetime(${resource.created_at})`), desc(resource.id))
      .limit(limit);
  }

  async listProjectOutputs(
    projectId: string,
    capabilityId?: string,
    options: OutputListOptions = {},
  ): Promise<OutputRecord[]> {
    return this.listScopedOutputs(eq(resource.project_id, projectId), capabilityId, options);
  }

  async listProjectOutputsForRuns(
    projectId: string,
    runIds: readonly string[],
  ): Promise<OutputRecord[]> {
    const uniqueRunIds = [...new Set(runIds)];

    if (uniqueRunIds.length === 0) {
      return [];
    }

    return this.database
      .select(outputColumns)
      .from(resource)
      .where(
        and(isOutput, eq(resource.project_id, projectId), isInList(provenanceRunId, uniqueRunIds)),
      )
      .orderBy(asc(resource.created_at));
  }

  async listProjectOutputsForTaskRuns(
    projectId: string,
    runs: readonly { id: string; conversationId: string }[],
  ): Promise<OutputRecord[]> {
    if (runs.length === 0) {
      return [];
    }

    const runIds = [...new Set(runs.map((run) => run.id))];
    const conversationIds = [...new Set(runs.map((run) => run.conversationId))];
    const outputs = await this.database
      .select(outputColumns)
      .from(resource)
      .where(
        and(
          isOutput,
          eq(resource.project_id, projectId),
          or(inArray(resource.conversation_id, conversationIds), isInList(provenanceRunId, runIds)),
        ),
      )
      .orderBy(asc(resource.created_at), asc(resource.id));

    return withoutPendingDeletions(outputs);
  }

  async listOutputsForRun(runId: string): Promise<OutputRecord[]> {
    const outputs = await this.database
      .select(outputColumns)
      .from(resource)
      .where(and(isOutput, eq(provenanceRunId, runId)))
      .orderBy(asc(resource.created_at), asc(resource.id));

    return withoutPendingDeletions(outputs);
  }

  async listCollectionOutputs(collectionId: string): Promise<OutputRecord[]> {
    const outputs = await this.database
      .select(outputColumns)
      .from(resource)
      .where(
        and(
          isOutput,
          or(
            eq(resource.collection_id, collectionId),
            inArray(
              resource.conversation_id,
              this.database
                .select({ id: conversation.id })
                .from(conversation)
                .where(eq(conversation.group_id, collectionId)),
            ),
          ),
        ),
      )
      .orderBy(desc(sql`datetime(${resource.created_at})`), desc(resource.id))
      .limit(200);

    return withoutPendingDeletions(outputs);
  }

  async listLinkedOutputs(collectionId: string): Promise<OutputRecord[]> {
    const outputs = await this.database
      .select(outputColumns)
      .from(resource)
      .innerJoin(
        resourceLink,
        and(eq(resourceLink.kind, "output_collection"), eq(resourceLink.output_id, resource.id)),
      )
      .where(and(isOutput, eq(resourceLink.collection_id, collectionId)))
      .orderBy(desc(resource.created_at), desc(resource.id));

    return withoutPendingDeletions(outputs);
  }

  async linkOutputs(collectionId: string, outputIds: string[]): Promise<number> {
    if (outputIds.length === 0) {
      return 0;
    }

    const results = await this.executeStatements(
      outputIds.map((outputId) =>
        this.database
          .insert(resourceLink)
          .values({ kind: "output_collection", collection_id: collectionId, output_id: outputId })
          .onConflictDoNothing(),
      ),
    );

    return results.filter((result) => result.success && result.meta.changes > 0).length;
  }

  private async listScopedOutputs(
    scope: SQL | undefined,
    capabilityId: string | undefined,
    options: OutputListOptions,
  ): Promise<OutputRecord[]> {
    const createdAt = sql`datetime(${resource.created_at})`;
    const outputs = await this.database
      .select(outputColumns)
      .from(resource)
      .where(
        and(
          isOutput,
          scope,
          capabilityId ? eq(resource.capability_id, capabilityId) : undefined,
          options.kind ? eq(resource.kind, options.kind) : undefined,
          options.ungrouped ? isNull(resource.group_id) : undefined,
          options.excludeCapabilityIds?.length
            ? notInArray(resource.capability_id, [...options.excludeCapabilityIds])
            : undefined,
          options.after
            ? precedes(
                [createdAt, resource.id],
                sql`${this.database
                  .select({ createdAt, id: resource.id })
                  .from(resource)
                  .where(and(isOutput, eq(resource.id, options.after)))}`,
              )
            : undefined,
        ),
      )
      .orderBy(desc(createdAt), desc(resource.id))
      .limit(options.limit ?? 100);

    return withoutPendingDeletions(outputs);
  }

  async listPersonalOutputGroup(
    userId: number,
    capabilityId: string,
    groupId: string,
    kind?: string,
  ): Promise<OutputRecord[]> {
    const outputs = await this.selectMany(
      and(isPersonalTo(userId), isInGroup(groupId, { capabilityId, kind })),
    );

    return withoutPendingDeletions(outputs);
  }

  async listProjectOutputGroup(
    projectId: string,
    capabilityId: string,
    groupId: string,
    kind?: string,
  ): Promise<OutputRecord[]> {
    const outputs = await this.selectMany(
      and(eq(resource.project_id, projectId), isInGroup(groupId, { capabilityId, kind })),
    );

    return withoutPendingDeletions(outputs);
  }

  async updateOutput(
    outputId: string,
    input: UpdateOutputRecord,
    audit?: OutputAuditRecord,
  ): Promise<OutputRecord> {
    const existing = await this.selectOne(eq(resource.id, outputId));

    if (!existing) {
      throw new AssistantError("Output not found", ErrorType.NOT_FOUND, 404);
    }

    if (existing.revision !== input.expectedRevision) {
      throw new AssistantError("Output has changed", ErrorType.CONFLICT_ERROR, 409);
    }

    const nextRevision = existing.revision + 1;

    const revisionInsert = this.database
      .insert(resourceRevision)
      .values({
        resource_type: "output",
        output_id: outputId,
        revision: existing.revision,
        title: existing.title,
        status: existing.status,
        sensitivity: existing.sensitivity,
        content: sql`${existing.content}`,
        provenance_json: sql`${existing.provenance_json ?? null}`,
        created_by_user_id: existing.revision_created_by_user_id ?? existing.created_by_user_id,
        created_at: existing.revision_created_at ?? existing.updated_at ?? existing.created_at,
        operation: existing.revision_operation ?? (existing.revision === 1 ? "created" : "updated"),
        restored_from_revision: existing.restored_from_revision ?? null,
      })
      .onConflictDoNothing();
    const updateStatement = this.database
      .update(resource)
      .set({
        title: input.title,
        status: input.status,
        sensitivity: input.sensitivity,
        content: input.content === undefined ? undefined : serialiseContent(input.content),
        revision: nextRevision,
        revision_created_by_user_id: input.updatedByUserId,
        revision_created_at: new Date().toISOString(),
        revision_operation: input.operation ?? "updated",
        restored_from_revision: input.restoredFromRevision ?? null,
      })
      .where(
        and(
          isOutput,
          eq(resource.id, outputId),
          eq(resource.revision, input.expectedRevision),
          or(
            and(
              isNull(resource.project_id),
              eq(resource.created_by_user_id, input.updatedByUserId),
            ),
            exists(
              this.database
                .select({ found: sql`1` })
                .from(project)
                .innerJoin(
                  resourceGrant,
                  and(
                    eq(resourceGrant.kind, "membership"),
                    eq(resourceGrant.workspace_id, project.workspace_id),
                  ),
                )
                .where(
                  and(
                    eq(project.id, resource.project_id),
                    eq(resourceGrant.user_id, input.updatedByUserId),
                    or(
                      eq(resource.created_by_user_id, input.updatedByUserId),
                      inArray(resourceGrant.role, ["owner", "admin"]),
                    ),
                  ),
                ),
            ),
          ),
        ),
      );
    const keepRevision = input.keepRevision ?? true;
    const auditStatement = audit
      ? this.database.run(sql`INSERT INTO workspace_audit_record
          (id, workspace_id, actor_user_id, action, target_type, target_id, metadata)
        SELECT ${generateId()}, ${audit.workspaceId}, ${audit.actorUserId}, ${audit.action}, 'output',
          ${audit.outputId}, ${JSON.stringify(audit.metadata)}
        WHERE changes() = 1`)
      : null;
    const results = await this.executeStatements([
      ...(keepRevision ? [revisionInsert] : []),
      updateStatement,
      ...(auditStatement ? [auditStatement] : []),
    ]);

    if ((results[keepRevision ? 1 : 0]?.meta.changes ?? 0) < 1) {
      throw new AssistantError("Output has changed", ErrorType.CONFLICT_ERROR, 409);
    }

    await this.cache?.delete(KVCache.createKey("output", outputId));
    const updated = await this.selectOne(eq(resource.id, outputId));

    if (!updated || updated.revision !== nextRevision) {
      throw new AssistantError("Output update conflicted", ErrorType.CONFLICT_ERROR, 409);
    }

    await publishOutputChanged({ env: this.env }, updated);

    return updated;
  }

  async attachOutputFile(
    outputId: string,
    file: { storageKey: string; mimeType: string; filename: string; byteSize: number },
  ): Promise<void> {
    await this.database
      .update(resource)
      .set({
        storage_key: file.storageKey,
        mime_type: file.mimeType,
        filename: file.filename,
        byte_size: file.byteSize,
      })
      .where(and(isOutput, eq(resource.id, outputId)));
    await this.cache?.delete(KVCache.createKey("output", outputId));
  }

  async readViewerState(outputId: string, userId: number): Promise<string | null> {
    const row = await this.database
      .select({
        state: sql<
          string | null
        >`json_extract(${resource.metadata}, '$.viewerState."' || ${String(userId)} || '"')`,
      })
      .from(resource)
      .where(and(isOutput, eq(resource.id, outputId)))
      .get();

    return row?.state ?? null;
  }

  async writeViewerState(
    outputId: string,
    userId: number,
    state: Record<string, unknown>,
  ): Promise<void> {
    await this.database
      .update(resource)
      .set({
        metadata: sql`json_set(COALESCE(${resource.metadata}, '{}'),
          '$.viewerState."' || ${String(userId)} || '"', json(${JSON.stringify(state)}))`,
        updated_at: keepValue(resource.updated_at),
      })
      .where(and(isOutput, eq(resource.id, outputId)));
  }

  async deleteOutput(outputId: string): Promise<void> {
    const output = await this.getOutputIncludingDeleting(outputId);

    await this.database.delete(resource).where(and(isOutput, eq(resource.id, outputId)));
    await this.cache?.delete(KVCache.createKey("output", outputId));

    if (output) {
      await publishOutputChanged({ env: this.env }, output);
    }
  }

  async deleteOutputs(outputIds: string[], audit?: OutputAuditRecord): Promise<void> {
    if (outputIds.length === 0) {
      return;
    }

    const outputs = await this.getOutputsByIds(outputIds);

    const deletion = this.database
      .delete(resource)
      .where(and(isOutput, inArray(resource.id, outputIds)));

    await (audit ? this.database.batch([deletion, this.prepareAudit(audit)]) : deletion);

    const { cache } = this;

    if (cache) {
      await Promise.all(
        outputIds.map((outputId) => cache.delete(KVCache.createKey("output", outputId))),
      );
    }

    await Promise.all(outputs.map((output) => publishOutputChanged({ env: this.env }, output)));
  }

  async deletePersonalOutputGroup(
    userId: number,
    capabilityId: string,
    groupId: string,
    kind?: string,
  ): Promise<void> {
    await this.database
      .delete(resource)
      .where(and(isOutput, isPersonalTo(userId), isInGroup(groupId, { capabilityId, kind })));
    await publishResourceEvent({ env: this.env }, { kind: "personal", userId }, "output.changed");
  }

  async deleteProjectOutputGroup(
    projectId: string,
    capabilityId: string,
    groupId: string,
    kind?: string,
  ): Promise<void> {
    await this.database
      .delete(resource)
      .where(
        and(
          isOutput,
          eq(resource.project_id, projectId),
          isInGroup(groupId, { capabilityId, kind }),
        ),
      );
    await publishResourceEvent({ env: this.env }, { kind: "project", projectId }, "output.changed");
  }

  async attachSources(outputId: string, sourceIds: string[]): Promise<void> {
    if (sourceIds.length === 0) {
      return;
    }

    const output = await this.getOutputIncludingDeleting(outputId);

    if (!output) {
      return;
    }

    const provenance = addOutputProvenanceSources(
      parseOutputProvenance(output.provenance_json, output.created_at),
      sourceIds,
    );
    const statements = [
      ...sourceIds.map((sourceId) =>
        this.database
          .insert(resourceLink)
          .values({ kind: "output_source", output_id: outputId, source_id: sourceId })
          .onConflictDoNothing(),
      ),
      this.database
        .update(resource)
        .set({ provenance_json: provenance, updated_at: keepValue(resource.updated_at) })
        .where(and(isOutput, eq(resource.id, outputId))),
    ];

    await this.executeStatements(statements);
    await this.cache?.delete(KVCache.createKey("output", outputId));
  }

  async createShare(input: {
    id: string;
    outputId: string;
    tokenHash: string;
    createdByUserId: number;
    expiresAt?: string | null;
  }): Promise<OutputShareRecord> {
    const share =
      (await this.database
        .insert(resourceGrant)
        .values({
          kind: "output",
          id: input.id,
          output_id: input.outputId,
          token_hash: input.tokenHash,
          permission: "view",
          created_by_user_id: input.createdByUserId,
          expires_at: input.expiresAt ?? null,
        })
        .returning(outputShareColumns)
        .get()) ?? null;

    if (!share) {
      throw new AssistantError("Failed to create share", ErrorType.DATABASE_ERROR);
    }

    return share;
  }

  async getShareByTokenHash(tokenHash: string): Promise<OutputShareRecord | null> {
    return (
      (await this.database
        .select(outputShareColumns)
        .from(resourceGrant)
        .where(and(eq(resourceGrant.kind, "output"), eq(resourceGrant.token_hash, tokenHash)))
        .get()) ?? null
    );
  }

  async listShares(outputId: string): Promise<OutputShareRecord[]> {
    return this.database
      .select(outputShareColumns)
      .from(resourceGrant)
      .where(and(eq(resourceGrant.kind, "output"), eq(resourceGrant.output_id, outputId)))
      .orderBy(desc(resourceGrant.created_at));
  }

  async revokeShare(outputId: string, shareId: string): Promise<void> {
    await this.database
      .update(resourceGrant)
      .set({
        revoked_at: new Date().toISOString(),
        updated_at: keepValue(resourceGrant.updated_at),
      })
      .where(
        and(
          eq(resourceGrant.kind, "output"),
          eq(resourceGrant.id, shareId),
          eq(resourceGrant.output_id, outputId),
          isNull(resourceGrant.revoked_at),
        ),
      );
  }

  async deleteRevisions(outputId: string): Promise<void> {
    await this.database
      .delete(resourceRevision)
      .where(and(isOutputRevision, eq(resourceRevision.output_id, outputId)));
  }

  async listRevisions(outputId: string): Promise<OutputRevisionRecord[]> {
    return this.database
      .select(outputRevisionColumns)
      .from(resourceRevision)
      .where(and(isOutputRevision, eq(resourceRevision.output_id, outputId)))
      .orderBy(desc(resourceRevision.revision));
  }

  async getRevision(outputId: string, revision: number): Promise<OutputRevisionRecord | null> {
    return (
      (await this.database
        .select(outputRevisionColumns)
        .from(resourceRevision)
        .where(
          and(
            isOutputRevision,
            eq(resourceRevision.output_id, outputId),
            eq(resourceRevision.revision, revision),
          ),
        )
        .get()) ?? null
    );
  }

  private async selectOne(condition: SQL | undefined): Promise<OutputRecord | null> {
    const output = await this.database
      .select(outputColumns)
      .from(resource)
      .where(and(isOutput, condition))
      .get();

    return output ?? null;
  }

  private selectMany(condition: SQL | undefined): Promise<OutputRecord[]> {
    return this.database
      .select(outputColumns)
      .from(resource)
      .where(and(isOutput, condition))
      .orderBy(desc(resource.updated_at), desc(resource.created_at));
  }
}

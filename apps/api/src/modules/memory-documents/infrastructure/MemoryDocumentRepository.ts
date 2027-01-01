import type { MemoryDocumentType, MemoryEvidence } from "@ngriffin_uk/polychat-schemas";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  isNotNull,
  isNull,
  sql,
  exists,
  notExists,
} from "drizzle-orm";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import { memoryColumns } from "~/infrastructure/database/resource-storage";
import {
  type MemoryDocumentRow,
  type MemoryDocumentRevisionRow,
  type MemoryReflectionResultRow,
  memoryReflection,
  resource,
  resourceRevision,
  tasks,
  teammateContext,
} from "~/infrastructure/database/schema";
import {
  currentTimestamp,
  keepValue,
  requiredColumn,
  typedColumn,
} from "~/infrastructure/database/sql";
import { serialiseMemoryEvidence } from "~/modules/memory-documents/domain/evidence";

const memoryDocumentRevisionColumns = {
  ...getTableColumns(resourceRevision),
  document_id: requiredColumn(resourceRevision.document_id),
  created_by: requiredColumn(resourceRevision.created_by),
  content: typedColumn<MemoryDocumentRevisionRow["content"]>(resourceRevision.content),
};

const memoryReflectionResultColumns = {
  ...getTableColumns(memoryReflection),
  revision: requiredColumn(memoryReflection.revision),
  status: requiredColumn(memoryReflection.status),
  evidence_json: requiredColumn(memoryReflection.evidence_json),
};

export interface MemoryDocumentScopeKey {
  scopeType: "personal" | "project";
  scopeId: string;
}

export type MemoryDocumentDetails = {
  description: string;
  type: MemoryDocumentType | null;
};

export interface CreateMemoryDocumentRecord extends MemoryDocumentScopeKey {
  kind?: "memory" | "conversation_brief" | "teammate_context";
  name: string;
  content: string;
  details?: MemoryDocumentDetails;
  createdByUserId: number;
  operationId?: string;
  evidence?: readonly MemoryEvidence[];
}

export interface AppendMemoryDocumentRevision {
  documentId: string;
  content: string;
  details?: MemoryDocumentDetails;
  changeNote?: string | null;
  createdByUserId: number;
  expectedRevision: number;
  operationId?: string;
  evidence?: readonly MemoryEvidence[];
}

export interface CommitMemoryReflection {
  operationId: string;
  contextId: string;
  conversationId: string;
  afterMessageId: string | null;
  throughMessageId: string;
  base: MemoryDocumentRow;
  content: string;
  changeNote: string;
  evidenceJson: string;
  evidence: readonly MemoryEvidence[];
  userId: number;
  taskId: string;
  ownerToken: string;
}

export class MemoryDocumentRepository extends BaseRepository {
  public async listDocuments(scope: MemoryDocumentScopeKey): Promise<MemoryDocumentRow[]> {
    return this.database
      .select(memoryColumns)
      .from(resource)
      .where(
        and(
          eq(resource.resource_type, "memory"),
          eq(resource.scope_type, scope.scopeType),
          eq(resource.scope_id, scope.scopeId),
          eq(resource.kind, "memory"),
          isNull(resource.deleted_at),
        ),
      )
      .orderBy(asc(resource.title));
  }

  public async getDocumentByName(
    scope: MemoryDocumentScopeKey,
    name: string,
  ): Promise<MemoryDocumentRow | null> {
    return (
      (await this.database
        .select(memoryColumns)
        .from(resource)
        .where(
          and(
            eq(resource.resource_type, "memory"),
            eq(resource.scope_type, scope.scopeType),
            eq(resource.scope_id, scope.scopeId),
            eq(resource.kind, "memory"),
            eq(resource.title, name),
            isNull(resource.deleted_at),
          ),
        )
        .get()) ?? null
    );
  }

  public async getDocumentById(documentId: string): Promise<MemoryDocumentRow | null> {
    return (
      (await this.database
        .select(memoryColumns)
        .from(resource)
        .where(
          and(
            eq(resource.resource_type, "memory"),
            eq(resource.id, documentId),
            isNull(resource.deleted_at),
          ),
        )
        .get()) ?? null
    );
  }

  public async createDocument(record: CreateMemoryDocumentRecord): Promise<MemoryDocumentRow> {
    const id = generateId();

    await this.database.batch([
      this.database.insert(resource).values({
        resource_type: "memory",
        id,
        scope_type: record.scopeType,
        scope_id: record.scopeId,
        kind: record.kind ?? "memory",
        title: record.name,
        content: record.content,
        metadata: record.details ?? {},
        revision: 1,
        created_by_user_id: record.createdByUserId,
      }),
      this.database.insert(resourceRevision).values({
        resource_type: "memory",
        id: generateId(),
        document_id: id,
        revision: 1,
        text_content: record.content,
        change_note: "Created",
        created_by: record.createdByUserId,
        operation_id: record.operationId ?? null,
        evidence_json: serialiseMemoryEvidence(record.evidence),
      }),
    ]);

    const created = await this.getDocumentById(id);

    if (!created) {
      throw new AssistantError("Could not create the memory document", ErrorType.DATABASE_ERROR);
    }

    return created;
  }

  public async appendRevision(
    input: AppendMemoryDocumentRevision,
  ): Promise<MemoryDocumentRow | null> {
    const operationId = input.operationId ?? null;
    const results = await this.executeStatements(this.revisionStatements(input));

    if (!results[0]?.meta?.changes) {
      if (!operationId || !(await this.hasOperation(input.documentId, operationId))) {
        return null;
      }
    }

    return this.getDocumentById(input.documentId);
  }

  public async softDeleteDocument(documentId: string): Promise<void> {
    await this.database
      .update(resource)
      .set({ deleted_at: currentTimestamp, updated_at: keepValue(resource.updated_at) })
      .where(
        and(
          eq(resource.resource_type, "memory"),
          eq(resource.id, documentId),
          isNull(resource.deleted_at),
        ),
      );
  }

  public async listRevisions(documentId: string): Promise<MemoryDocumentRevisionRow[]> {
    return this.database
      .select({
        ...memoryDocumentRevisionColumns,
        content: requiredColumn(resourceRevision.text_content),
      })
      .from(resourceRevision)
      .where(
        and(
          eq(resourceRevision.resource_type, "memory"),
          eq(resourceRevision.document_id, documentId),
        ),
      )
      .orderBy(desc(resourceRevision.revision));
  }

  public async listRecentEvidence(documentId: string, revisions: number): Promise<string[]> {
    const rows = await this.database
      .select({ evidence_json: requiredColumn(resourceRevision.evidence_json) })
      .from(resourceRevision)
      .where(
        and(
          eq(resourceRevision.resource_type, "memory"),
          eq(resourceRevision.document_id, documentId),
          isNotNull(resourceRevision.evidence_json),
        ),
      )
      .orderBy(desc(resourceRevision.revision))
      .limit(revisions);

    return rows.map((row) => row.evidence_json);
  }

  async reflectionCheckpoint(contextId: string, conversationId: string): Promise<string | null> {
    const row = await this.database
      .select({ message_id: memoryReflection.through_message_id })
      .from(memoryReflection)
      .where(
        and(
          eq(memoryReflection.record_kind, "checkpoint"),
          eq(memoryReflection.context_id, contextId),
          eq(memoryReflection.conversation_id, conversationId),
        ),
      )
      .get();

    return row?.message_id ?? null;
  }

  async reflectionOutcome(operationId: string): Promise<MemoryReflectionResultRow | null> {
    return (
      (await this.database
        .select(memoryReflectionResultColumns)
        .from(memoryReflection)
        .where(
          and(eq(memoryReflection.record_kind, "result"), eq(memoryReflection.id, operationId)),
        )
        .get()) ?? null
    );
  }

  async commitReflection(input: CommitMemoryReflection): Promise<MemoryReflectionResultRow | null> {
    const changed = input.content !== input.base.content;
    const revision = input.base.revision + Number(changed);

    const checkpointIsCurrent = sql`${this.database
      .select({ through_message_id: memoryReflection.through_message_id })
      .from(memoryReflection)
      .where(
        and(
          eq(memoryReflection.record_kind, "checkpoint"),
          eq(memoryReflection.context_id, input.contextId),
          eq(memoryReflection.conversation_id, input.conversationId),
        ),
      )} IS ${input.afterMessageId}`;
    const contextOwnsDocument = exists(
      this.database
        .select({ found: sql`1` })
        .from(teammateContext)
        .where(
          and(
            eq(teammateContext.id, input.contextId),
            eq(teammateContext.status, "active"),
            eq(teammateContext.actor_user_id, input.userId),
            eq(teammateContext.memory_document_id, resource.id),
          ),
        ),
    );
    const ownsExecution = exists(
      this.database
        .select({ found: sql`1` })
        .from(tasks)
        .where(
          and(
            eq(tasks.id, input.taskId),
            eq(tasks.status, "running"),
            eq(tasks.execution_owner_token, input.ownerToken),
          ),
        ),
    );
    const canReflect = and(
      eq(resource.resource_type, "memory"),
      eq(resource.id, input.base.id),
      eq(resource.revision, input.base.revision),
      isNull(resource.deleted_at),
      checkpointIsCurrent,
      contextOwnsDocument,
      ownsExecution,
    );

    await this.executeStatements([
      this.database.run(sql`INSERT OR IGNORE INTO memory_reflection
        (record_kind, id, context_id, conversation_id, through_message_id, revision, status, evidence_json)
        SELECT 'result', ${input.operationId}, ${input.contextId}, ${input.conversationId},
          ${input.throughMessageId}, ${revision}, ${changed ? "applied" : "no_change"}, ${input.evidenceJson}
        FROM ${resource}
        WHERE ${canReflect}`),
      ...(changed
        ? this.revisionStatements(
            {
              documentId: input.base.id,
              expectedRevision: input.base.revision,
              content: input.content,
              changeNote: input.changeNote,
              createdByUserId: input.userId,
              operationId: input.operationId,
              evidence: input.evidence,
            },
            input.operationId,
          )
        : []),
      this.database.run(sql`INSERT INTO memory_reflection
        (record_kind, id, context_id, conversation_id, through_message_id)
        SELECT 'checkpoint', ${generateId()}, context_id, conversation_id, through_message_id
        FROM memory_reflection
        WHERE record_kind = 'result' AND id = ${input.operationId} AND ${checkpointIsCurrent}
        ON CONFLICT(context_id, conversation_id) WHERE record_kind = 'checkpoint'
        DO UPDATE SET through_message_id = excluded.through_message_id, updated_at = CURRENT_TIMESTAMP`),
    ]);

    return this.reflectionOutcome(input.operationId);
  }

  private revisionStatements(input: AppendMemoryDocumentRevision, reflectionOperationId?: string) {
    const nextRevision = input.expectedRevision + 1;
    const operationId = input.operationId ?? null;

    const operationIsNew = operationId
      ? notExists(
          this.database
            .select({ found: sql`1` })
            .from(resourceRevision)
            .where(
              and(
                eq(resourceRevision.resource_type, "memory"),
                eq(resourceRevision.document_id, input.documentId),
                eq(resourceRevision.operation_id, operationId),
              ),
            ),
        )
      : undefined;
    const reflectionWasApplied = reflectionOperationId
      ? exists(
          this.database
            .select({ found: sql`1` })
            .from(memoryReflection)
            .where(
              and(
                eq(memoryReflection.record_kind, "result"),
                eq(memoryReflection.id, reflectionOperationId),
                eq(memoryReflection.revision, nextRevision),
                eq(memoryReflection.status, "applied"),
              ),
            ),
        )
      : undefined;

    return [
      this.database
        .update(resource)
        .set({
          content: input.content,
          metadata: input.details ?? undefined,
          revision: nextRevision,
        })
        .where(
          and(
            eq(resource.resource_type, "memory"),
            eq(resource.id, input.documentId),
            eq(resource.revision, input.expectedRevision),
            isNull(resource.deleted_at),
            operationIsNew,
            reflectionWasApplied,
          ),
        ),
      this.database.run(sql`INSERT INTO resource_revision
           (resource_type, id, document_id, revision, text_content, change_note, created_by, operation_id, evidence_json)
         SELECT 'memory', ${generateId()}, ${input.documentId}, ${nextRevision}, ${input.content},
           ${input.changeNote ?? null}, ${input.createdByUserId}, ${operationId},
           ${serialiseMemoryEvidence(input.evidence)}
         WHERE changes() > 0`),
    ];
  }

  private async hasOperation(documentId: string, operationId: string): Promise<boolean> {
    const row = await this.database
      .select({ found: sql`1` })
      .from(resourceRevision)
      .where(
        and(
          eq(resourceRevision.resource_type, "memory"),
          eq(resourceRevision.document_id, documentId),
          eq(resourceRevision.operation_id, operationId),
        ),
      )
      .get();

    return row !== undefined;
  }
}

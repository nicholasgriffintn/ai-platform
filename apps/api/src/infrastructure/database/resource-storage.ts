import { sql } from "drizzle-orm";

import { resource, resourceCollection } from "~/infrastructure/database/schema";
import { requiredColumn, typedColumn } from "~/infrastructure/database/sql";
import type { OutputRecord } from "~/modules/outputs/infrastructure/OutputRepository";
import type { SourceRecord } from "~/modules/sources/infrastructure/SourceRepository";

export function resourceScope(
  userId: number,
  projectId?: string | null,
): { scope_type: "project" | "personal"; scope_id: string } {
  return {
    scope_type: projectId ? "project" : "personal",
    scope_id: projectId ?? String(userId),
  };
}

export const memoryColumns = {
  id: resource.id,
  scope_type: resource.scope_type,
  scope_id: resource.scope_id,
  name: requiredColumn(resource.title),
  content: requiredColumn(resource.content),
  metadata: typedColumn<string | null>(resource.metadata),
  revision: requiredColumn(resource.revision),
  created_by: resource.created_by_user_id,
  deleted_at: resource.deleted_at,
  created_at: resource.created_at,
  updated_at: requiredColumn(resource.updated_at),
  kind: typedColumn<"memory" | "conversation_brief" | "teammate_context">(resource.kind),
};

export const synthesisColumns = {
  id: resource.id,
  user_id: resource.created_by_user_id,
  synthesis_text: requiredColumn(resource.content),
  synthesis_version: resource.revision,
  memory_ids: resource.memory_ids,
  memory_count: resource.memory_count,
  tokens_used: resource.tokens_used,
  namespace: resource.namespace,
  is_active: resource.is_active,
  superseded_by: resource.superseded_by,
  created_at: resource.created_at,
  updated_at: resource.updated_at,
};

export const sourceColumns = {
  id: resource.id,
  created_by_user_id: resource.created_by_user_id,
  project_id: resource.project_id,
  conversation_id: resource.conversation_id,
  connection_id: resource.connection_id,
  kind: typedColumn<SourceRecord["kind"]>(resource.kind),
  title: requiredColumn(resource.title),
  status: typedColumn<SourceRecord["status"]>(resource.status),
  content: resource.content,
  provider: resource.provider,
  external_uri: resource.external_uri,
  vector_id: resource.vector_id,
  metadata: typedColumn<SourceRecord["metadata"]>(resource.metadata),
  storage_key: resource.storage_key,
  mime_type: resource.mime_type,
  filename: resource.filename,
  byte_size: resource.byte_size,
  revision: requiredColumn(resource.revision),
  created_at: resource.created_at,
  updated_at: resource.updated_at,
  search_revision: resource.search_revision,
};

export const outputColumns = {
  id: resource.id,
  created_by_user_id: resource.created_by_user_id,
  project_id: resource.project_id,
  conversation_id: resource.conversation_id,
  parent_output_id: resource.parent_output_id,
  capability_id: requiredColumn(resource.capability_id),
  group_id: resource.group_id,
  collection_id: resource.collection_id,
  kind: requiredColumn(resource.kind),
  title: requiredColumn(resource.title),
  status: typedColumn<OutputRecord["status"]>(resource.status),
  sensitivity: typedColumn<OutputRecord["sensitivity"]>(resource.sensitivity),
  content: requiredColumn(resource.content),
  storage_key: resource.storage_key,
  mime_type: resource.mime_type,
  filename: resource.filename,
  byte_size: resource.byte_size,
  revision: requiredColumn(resource.revision),
  created_at: resource.created_at,
  updated_at: resource.updated_at,
  provenance_json: typedColumn<string | null>(resource.provenance_json),
  revision_created_by_user_id: resource.revision_created_by_user_id,
  revision_created_at: resource.revision_created_at,
  revision_operation: resource.revision_operation,
  restored_from_revision: resource.restored_from_revision,
};

export const collectionReference = sql<string>`json_object(
  'id', ${resourceCollection.id},
  'name', ${resourceCollection.title},
  'scope', CASE WHEN ${resourceCollection.project_id} IS NULL
    THEN json_object('kind', 'personal')
    ELSE json_object('kind', 'project', 'projectId', ${resourceCollection.project_id})
  END
)`;

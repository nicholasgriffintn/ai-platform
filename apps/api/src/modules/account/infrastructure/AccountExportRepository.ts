import { and, gt, inArray, type SQL, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { SQLiteColumn, SQLiteSelect } from "drizzle-orm/sqlite-core";

import { BaseRepository, D1_MAX_BOUND_PARAMETERS } from "~/infrastructure/database/BaseRepository";
import type { DatabaseClient } from "~/infrastructure/database/client";
import {
  approval,
  benchmarkRun,
  benchmarkVote,
  conversation,
  correction,
  documentComment,
  eventSubscription,
  goal,
  message,
  outputReview,
  project,
  projectTask,
  resource,
  resourceCollection,
  resourceGrant,
  resourceRevision,
  routineOutcome,
  teammates,
  template,
  trainingExamples,
  userPet,
  userResourceState,
} from "~/infrastructure/database/schema";
import { rawColumns, requiredColumn } from "~/infrastructure/database/sql";

type ResourceType = typeof resource.$inferSelect.resource_type;

export type AccountExportRow = Record<string, unknown>;

export const ACCOUNT_EXPORT_PAGE_SIZE = 200;
export const ACCOUNT_EXPORT_MESSAGE_CONVERSATIONS = D1_MAX_BOUND_PARAMETERS - 10;

interface ExportScope {
  database: DatabaseClient;
  userId: number;
  after: string;
}

type ExportQuery<TRow> = (scope: ExportScope) => Promise<TRow[]>;

function memberWorkspaces({ database, userId }: ExportScope) {
  return database
    .select({ workspace_id: resourceGrant.workspace_id })
    .from(resourceGrant)
    .where(and(eq(resourceGrant.kind, "membership"), eq(resourceGrant.user_id, userId)));
}

function memberProjects(scope: ExportScope) {
  return scope.database
    .select({ id: project.id })
    .from(project)
    .where(inArray(project.workspace_id, memberWorkspaces(scope)));
}

function inReachableProject(scope: ExportScope, projectId: SQLiteColumn) {
  return or(isNull(projectId), inArray(projectId, memberProjects(scope)));
}

function inReachableWorkspace(scope: ExportScope, workspaceId: SQLiteColumn) {
  return or(isNull(workspaceId), inArray(workspaceId, memberWorkspaces(scope)));
}

function reachableConversations(scope: ExportScope) {
  return scope.database
    .select({ id: conversation.id })
    .from(conversation)
    .where(inReachableProject(scope, conversation.project_id));
}

function inReachableConversation(scope: ExportScope, conversationId: SQLiteColumn) {
  return or(isNull(conversationId), inArray(conversationId, reachableConversations(scope)));
}

function reachableResource(scope: ExportScope) {
  return and(
    isNull(resource.deleted_at),
    or(
      and(eq(resource.scope_type, "personal"), eq(resource.scope_id, String(scope.userId))),
      and(eq(resource.scope_type, "project"), inArray(resource.scope_id, memberProjects(scope))),
    ),
  );
}

function ownResource(scope: ExportScope, type?: ResourceType) {
  return and(
    type ? eq(resource.resource_type, type) : undefined,
    eq(resource.created_by_user_id, scope.userId),
    reachableResource(scope),
  );
}

function ownRevision(scope: ExportScope) {
  return and(
    sql`COALESCE(${resourceRevision.created_by}, ${resourceRevision.created_by_user_id}) = ${scope.userId}`,
    ownResource(scope),
  );
}

const revisionResource = and(
  eq(resource.resource_type, resourceRevision.resource_type),
  eq(
    resource.id,
    sql`COALESCE(${resourceRevision.document_id}, ${resourceRevision.skill_id},
      ${resourceRevision.output_id}, ${resourceRevision.source_id})`,
  ),
);

const currentSkillRevision = and(
  eq(resourceRevision.skill_id, resource.id),
  eq(
    resourceRevision.id,
    sql`COALESCE(${resource.stable_revision_id}, ${resource.draft_revision_id})`,
  ),
);

const commentedResource = and(
  eq(resource.id, sql`COALESCE(${documentComment.output_id}, ${documentComment.source_id})`),
  eq(
    resource.resource_type,
    sql`CASE WHEN ${documentComment.output_id} IS NULL THEN 'source' ELSE 'output' END`,
  ),
);

function exportPage<TQuery extends SQLiteSelect>(
  scope: ExportScope,
  query: TQuery,
  condition: SQL | undefined,
  cursor: SQLiteColumn,
) {
  return query
    .where(and(condition, gt(cursor, scope.after)))
    .orderBy(cursor)
    .limit(ACCOUNT_EXPORT_PAGE_SIZE);
}

const EXPORT_QUERIES = {
  conversations: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          ...rawColumns(conversation, [
            "id",
            "type",
            "title",
            "is_archived",
            "is_public",
            "project_id",
            "model_id",
            "parent_conversation_id",
            "created_at",
            "updated_at",
          ]),
        })
        .from(conversation)
        .$dynamic(),
      and(
        eq(conversation.user_id, scope.userId),
        inReachableProject(scope, conversation.project_id),
      ),
      conversation.id,
    ),
  memory: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          ...rawColumns(resource, [
            "id",
            "kind",
            "content",
            "metadata",
            "project_id",
            "revision",
            "created_at",
            "updated_at",
          ]),
          name: resource.title,
        })
        .from(resource)
        .$dynamic(),
      and(ownResource(scope, "memory")),
      resource.id,
    ),
  memory_syntheses: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          ...rawColumns(resource, [
            "id",
            "content",
            "revision",
            "namespace",
            "memory_count",
            "is_active",
            "created_at",
            "updated_at",
          ]),
        })
        .from(resource)
        .$dynamic(),
      and(ownResource(scope, "synthesis")),
      resource.id,
    ),
  sources: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          ...rawColumns(resource, [
            "id",
            "project_id",
            "conversation_id",
            "collection_id",
            "kind",
            "title",
            "status",
            "content",
            "provider",
            "external_uri",
            "mime_type",
            "filename",
            "byte_size",
            "revision",
            "created_at",
            "updated_at",
          ]),
        })
        .from(resource)
        .$dynamic(),
      and(ownResource(scope, "source")),
      resource.id,
    ),
  outputs: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          ...rawColumns(resource, [
            "id",
            "project_id",
            "conversation_id",
            "parent_output_id",
            "collection_id",
            "kind",
            "title",
            "status",
            "sensitivity",
            "content",
            "mime_type",
            "filename",
            "byte_size",
            "revision",
            "created_at",
            "updated_at",
          ]),
        })
        .from(resource)
        .$dynamic(),
      and(ownResource(scope, "output")),
      resource.id,
    ),
  skills: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          ...rawColumns(resource, ["id", "project_id", "archived_at", "created_at", "updated_at"]),
          ...rawColumns(resourceRevision, ["description"]),
          name: resource.title,
          byte_size: resourceRevision.size,
        })
        .from(resource)
        .leftJoin(resourceRevision, currentSkillRevision)
        .$dynamic(),
      and(ownResource(scope, "skill")),
      resource.id,
    ),
  collections: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          ...rawColumns(resourceCollection, [
            "id",
            "collection_type",
            "title",
            "description",
            "kind",
            "instructions",
            "guide",
            "project_id",
            "created_at",
            "updated_at",
          ]),
        })
        .from(resourceCollection)
        .$dynamic(),
      and(
        eq(resourceCollection.created_by_user_id, scope.userId),
        inReachableProject(scope, resourceCollection.project_id),
      ),
      resourceCollection.id,
    ),
  comments: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          ...rawColumns(documentComment, [
            "id",
            "output_id",
            "source_id",
            "parent_id",
            "body",
            "resolved",
            "created_at",
            "updated_at",
          ]),
        })
        .from(documentComment)
        .innerJoin(resource, commentedResource)
        .$dynamic(),
      and(eq(documentComment.author_user_id, scope.userId), reachableResource(scope)),
      documentComment.id,
    ),
  goals: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          ...rawColumns(goal, [
            "id",
            "conversation_id",
            "objective",
            "status",
            "source",
            "progress",
            "stopped_reason",
            "created_at",
            "updated_at",
            "completed_at",
          ]),
        })
        .from(goal)
        .$dynamic(),
      and(eq(goal.user_id, scope.userId), inReachableConversation(scope, goal.conversation_id)),
      goal.id,
    ),
  corrections: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          ...rawColumns(correction, [
            "id",
            "pattern",
            "quote",
            "conversation_id",
            "placement",
            "status",
            "created_at",
          ]),
        })
        .from(correction)
        .$dynamic(),
      and(
        eq(correction.user_id, scope.userId),
        inReachableConversation(scope, correction.conversation_id),
      ),
      correction.id,
    ),
  teammates: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          ...rawColumns(teammates, [
            "id",
            "kind",
            "name",
            "description",
            "model",
            "temperature",
            "max_steps",
            "system_prompt",
            "few_shot_examples",
            "enabled_tools",
            "skill_ids",
            "mode",
            "created_at",
            "updated_at",
          ]),
        })
        .from(teammates)
        .$dynamic(),
      and(eq(teammates.user_id, scope.userId), eq(teammates.owner_scope_type, "user")),
      teammates.id,
    ),
  templates: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          ...rawColumns(template, [
            "id",
            "kind",
            "name",
            "description",
            "category",
            "tags",
            "configuration",
            "status",
            "project_id",
            "created_at",
            "updated_at",
          ]),
        })
        .from(template)
        .$dynamic(),
      and(
        eq(template.created_by_user_id, scope.userId),
        inReachableWorkspace(scope, template.workspace_id),
      ),
      template.id,
    ),
  revisions: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          ...rawColumns(resourceRevision, [
            "id",
            "resource_type",
            "document_id",
            "skill_id",
            "output_id",
            "source_id",
            "revision",
            "title",
            "text_content",
            "content",
            "change_note",
            "description",
            "operation",
            "created_at",
          ]),
        })
        .from(resourceRevision)
        .innerJoin(resource, revisionResource)
        .$dynamic(),
      and(ownRevision(scope)),
      resourceRevision.id,
    ),
  tasks: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          ...rawColumns(projectTask, [
            "id",
            "project_id",
            "number",
            "key",
            "kind",
            "objective",
            "description",
            "priority",
            "parent_task_id",
            "start_at",
            "due_at",
            "status",
            "source",
            "acceptance_criteria",
            "assumptions",
            "kill_conditions",
            "retrospective",
            "expected_output",
            "constraints",
            "created_at",
            "updated_at",
            "completed_at",
          ]),
        })
        .from(projectTask)
        .$dynamic(),
      and(
        eq(projectTask.created_by_user_id, scope.userId),
        inArray(projectTask.project_id, memberProjects(scope)),
      ),
      projectTask.id,
    ),
  recipe_triggers: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          ...rawColumns(eventSubscription, [
            "id",
            "installation_id",
            "project_id",
            "provider_id",
            "trigger_slug",
            "configuration",
            "condition",
            "status",
            "created_at",
            "updated_at",
          ]),
        })
        .from(eventSubscription)
        .$dynamic(),
      and(
        eq(eventSubscription.created_by_user_id, scope.userId),
        inReachableProject(scope, eventSubscription.project_id),
      ),
      eventSubscription.id,
    ),
  routine_outcomes: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          ...rawColumns(routineOutcome, [
            "id",
            "project_id",
            "routine_kind",
            "routine_id",
            "run_id",
            "status",
            "false_completion",
            "occurred_at",
          ]),
        })
        .from(routineOutcome)
        .$dynamic(),
      and(
        eq(routineOutcome.user_id, scope.userId),
        inReachableProject(scope, routineOutcome.project_id),
      ),
      routineOutcome.id,
    ),
  saved_items: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          ...rawColumns(userResourceState, ["id", "message_id", "note", "saved_at"]),
          conversation_id: userResourceState.saved_conversation_id,
        })
        .from(userResourceState)
        .$dynamic(),
      and(
        eq(userResourceState.resource_type, "message"),
        eq(userResourceState.user_id, scope.userId),
        inArray(userResourceState.saved_conversation_id, reachableConversations(scope)),
      ),
      userResourceState.id,
    ),
  feedback: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          ...rawColumns(userResourceState, [
            "id",
            "resource_type",
            "teammate_id",
            "publication_id",
            "rating",
            "verdict",
            "note",
            "created_at",
          ]),
        })
        .from(userResourceState)
        .$dynamic(),
      and(
        inArray(userResourceState.resource_type, ["teammate_rating", "teammate_feedback"]),
        eq(userResourceState.user_id, scope.userId),
      ),
      userResourceState.id,
    ),
  output_reviews: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          ...rawColumns(outputReview, [
            "id",
            "output_id",
            "output_revision",
            "project_id",
            "verdict",
            "brief",
            "dissent",
            "created_at",
          ]),
        })
        .from(outputReview)
        .$dynamic(),
      and(
        eq(outputReview.reviewed_by_user_id, scope.userId),
        inReachableProject(scope, outputReview.project_id),
      ),
      outputReview.id,
    ),
  approvals: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          ...rawColumns(approval, [
            "id",
            "kind",
            "project_id",
            "state",
            "provider",
            "operation",
            "channel",
            "created_at",
            "resolved_at",
          ]),
        })
        .from(approval)
        .$dynamic(),
      and(eq(approval.user_id, scope.userId), inReachableProject(scope, approval.project_id)),
      approval.id,
    ),
  training_examples: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          ...rawColumns(trainingExamples, [
            "id",
            "conversation_id",
            "source",
            "app_name",
            "user_prompt",
            "assistant_response",
            "model_used",
            "feedback_rating",
            "feedback_comment",
            "created_at",
            "updated_at",
          ]),
        })
        .from(trainingExamples)
        .$dynamic(),
      and(
        eq(trainingExamples.user_id, scope.userId),
        inReachableConversation(scope, trainingExamples.conversation_id),
      ),
      trainingExamples.id,
    ),
  benchmark_runs: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          ...rawColumns(benchmarkRun, [
            "id",
            "benchmark_id",
            "version",
            "status",
            "items_total",
            "items_completed",
            "score",
            "metrics",
            "created_at",
            "completed_at",
          ]),
        })
        .from(benchmarkRun)
        .$dynamic(),
      and(
        eq(benchmarkRun.owner_user_id, scope.userId),
        inReachableWorkspace(scope, benchmarkRun.workspace_id),
      ),
      benchmarkRun.id,
    ),
  benchmark_votes: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          ...rawColumns(benchmarkVote, [
            "id",
            "benchmark_id",
            "version",
            "item_id",
            "winner",
            "created_at",
          ]),
        })
        .from(benchmarkVote)
        .$dynamic(),
      and(eq(benchmarkVote.voter_user_id, scope.userId)),
      benchmarkVote.id,
    ),
  pets: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          ...rawColumns(userPet, ["id", "name", "description", "origin", "prompt", "created_at"]),
        })
        .from(userPet)
        .$dynamic(),
      and(eq(userPet.user_id, scope.userId)),
      userPet.id,
    ),
} satisfies Record<string, ExportQuery<AccountExportRow>>;

const FILE_QUERIES = {
  sources: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          id: resource.id,
          storage_key: requiredColumn(resource.storage_key),
          byte_size: resource.byte_size,
          name: sql<string | null>`COALESCE(${resource.filename}, ${resource.title})`,
        })
        .from(resource)
        .$dynamic(),
      and(isNotNull(resource.storage_key), ownResource(scope, "source")),
      resource.id,
    ),
  outputs: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          id: resource.id,
          storage_key: requiredColumn(resource.storage_key),
          byte_size: resource.byte_size,
          name: sql<string | null>`COALESCE(${resource.filename}, ${resource.title})`,
        })
        .from(resource)
        .$dynamic(),
      and(isNotNull(resource.storage_key), ownResource(scope, "output")),
      resource.id,
    ),
  skills: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          id: resource.id,
          storage_key: requiredColumn(resourceRevision.storage_key),
          name: resource.title,
          byte_size: resourceRevision.size,
        })
        .from(resource)
        .innerJoin(resourceRevision, currentSkillRevision)
        .$dynamic(),
      and(isNotNull(resourceRevision.storage_key), ownResource(scope, "skill")),
      resource.id,
    ),
  revisions: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          id: resourceRevision.id,
          storage_key: requiredColumn(resourceRevision.storage_key),
          name: sql<
            string | null
          >`COALESCE(${resourceRevision.title}, ${resource.filename}, ${resource.title})`,
          byte_size: resourceRevision.size,
        })
        .from(resourceRevision)
        .innerJoin(resource, revisionResource)
        .$dynamic(),
      and(
        ownRevision(scope),
        isNotNull(resourceRevision.storage_key),
        sql`${resourceRevision.storage_key} IS NOT ${resource.storage_key}`,
        sql`${resourceRevision.id} IS NOT COALESCE(${resource.stable_revision_id}, ${resource.draft_revision_id})`,
      ),
      resourceRevision.id,
    ),
  pets: (scope) =>
    exportPage(
      scope,
      scope.database
        .select({
          id: userPet.id,
          name: userPet.name,
          storage_key: requiredColumn(userPet.sheet_key),
          byte_size: sql<null>`NULL`,
        })
        .from(userPet)
        .$dynamic(),
      and(eq(userPet.user_id, scope.userId), isNotNull(userPet.sheet_key)),
      userPet.id,
    ),
} satisfies Record<string, ExportQuery<AccountExportFileRow>>;

export const ACCOUNT_EXPORT_FILE_SECTIONS = Object.keys(FILE_QUERIES) as AccountExportFileSection[];

export type AccountExportFileSection = keyof typeof FILE_QUERIES;

export interface AccountExportFileRow {
  id: string;
  storage_key: string;
  name: string | null;
  byte_size: number | null;
}

export type AccountExportSection = keyof typeof EXPORT_QUERIES;

export class AccountExportRepository extends BaseRepository {
  public async listSection(
    section: AccountExportSection,
    userId: number,
    after: string,
  ): Promise<AccountExportRow[]> {
    return EXPORT_QUERIES[section]({ database: this.database, userId, after });
  }

  public async listFiles(
    section: AccountExportFileSection,
    userId: number,
    after: string,
  ): Promise<AccountExportFileRow[]> {
    return FILE_QUERIES[section]({ database: this.database, userId, after });
  }

  public async listMessages(
    conversationIds: readonly string[],
    after: string,
  ): Promise<AccountExportRow[]> {
    return this.database
      .select(
        rawColumns(message, [
          "id",
          "conversation_id",
          "parent_message_id",
          "role",
          "content",
          "parts",
          "citations",
          "name",
          "model",
          "status",
          "mode",
          "is_archived",
          "timestamp",
          "tool_calls",
          "tool_call_id",
          "tool_call_arguments",
          "created_at",
          "updated_at",
        ]),
      )
      .from(message)
      .where(and(inArray(message.conversation_id, conversationIds), gt(message.id, after)))
      .orderBy(message.id)
      .limit(ACCOUNT_EXPORT_PAGE_SIZE);
  }
}

import {
  documentCommentSchema,
  toListPage,
  type DocumentComment,
  type DocumentCommentSubject,
  type ListPage,
} from "@ngriffin_uk/polychat-schemas";
import {
  AssistantError,
  ErrorType,
  getErrorMessage,
} from "@ngriffin_uk/polychat-utility-server/errors";
import { and, eq, exists, inArray, isNull, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import {
  documentComment,
  project,
  resource,
  resourceGrant,
} from "~/infrastructure/database/schema";
import { follows } from "~/infrastructure/database/sql";

const COMMENT_PAGE_SIZE = 100;

type DocumentCommentRow = typeof documentComment.$inferSelect;

const SUBJECT_COLUMNS = {
  output: documentComment.output_id,
  source: documentComment.source_id,
} as const;

function isWorkspaceMember(userId: number) {
  return and(
    eq(resourceGrant.kind, "membership"),
    eq(resourceGrant.workspace_id, project.workspace_id),
    eq(resourceGrant.user_id, userId),
  );
}

function formatComment(row: DocumentCommentRow): DocumentComment {
  return documentCommentSchema.parse({
    id: row.id,
    outputId: row.output_id,
    sourceId: row.source_id,
    parentId: row.parent_id,
    anchor: row.anchor_json,
    sourceRevision: row.source_revision,
    body: row.body,
    authorUserId: row.author_user_id,
    resolved: row.resolved,
    revision: row.revision,
    mentionedTeammateId: row.mentioned_teammate_id,
    taskId: row.task_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

export class DocumentCommentRepository extends BaseRepository {
  async list(
    subject: DocumentCommentSubject,
    userId: number,
    after?: string,
  ): Promise<ListPage<DocumentComment>> {
    if (after && !(await this.get(subject, after, userId))) {
      throw new AssistantError("Comment cursor not found", ErrorType.PARAMS_ERROR, 400);
    }

    const isSubject = eq(SUBJECT_COLUMNS[subject.type], subject.id);
    const cursor = after
      ? follows(
          [documentComment.created_at, documentComment.id],
          this.database
            .select({ created_at: documentComment.created_at, id: documentComment.id })
            .from(documentComment)
            .where(and(isSubject, eq(documentComment.id, after))),
        )
      : undefined;
    const rows = await this.database
      .select()
      .from(documentComment)
      .where(and(isSubject, cursor, this.canRead(subject, userId)))
      .orderBy(documentComment.created_at, documentComment.id)
      .limit(COMMENT_PAGE_SIZE + 1);

    return toListPage(rows.map(formatComment), COMMENT_PAGE_SIZE, (comment) => comment.id);
  }

  private subjectResource(subject: DocumentCommentSubject) {
    return and(
      eq(resource.resource_type, subject.type),
      eq(resource.id, SUBJECT_COLUMNS[subject.type]),
    );
  }

  private canRead(subject: DocumentCommentSubject, userId: number) {
    const isProjectMember = exists(
      this.database
        .select({ found: sql`1` })
        .from(project)
        .innerJoin(resourceGrant, isWorkspaceMember(userId))
        .where(eq(project.id, resource.project_id)),
    );

    return exists(
      this.database
        .select({ found: sql`1` })
        .from(resource)
        .where(
          and(
            this.subjectResource(subject),
            or(
              and(isNull(resource.project_id), eq(resource.created_by_user_id, userId)),
              isProjectMember,
            ),
          ),
        ),
    );
  }

  private canResolve(subject: DocumentCommentSubject, userId: number) {
    const isProjectAdmin = exists(
      this.database
        .select({ found: sql`1` })
        .from(resource)
        .innerJoin(project, eq(project.id, resource.project_id))
        .innerJoin(resourceGrant, isWorkspaceMember(userId))
        .where(and(this.subjectResource(subject), inArray(resourceGrant.role, ["owner", "admin"]))),
    );

    return and(
      this.canRead(subject, userId),
      or(eq(documentComment.author_user_id, userId), isProjectAdmin),
    );
  }

  async get(
    subject: DocumentCommentSubject,
    commentId: string,
    userId: number,
  ): Promise<DocumentComment | null> {
    const row = await this.database
      .select()
      .from(documentComment)
      .where(
        and(
          eq(SUBJECT_COLUMNS[subject.type], subject.id),
          eq(documentComment.id, commentId),
          this.canRead(subject, userId),
        ),
      )
      .get();

    return row ? formatComment(row) : null;
  }

  async create(
    comment: DocumentComment,
    effects: BatchItem<"sqlite">[] = [],
  ): Promise<DocumentComment> {
    const statement = this.database.insert(documentComment).values({
      id: comment.id,
      output_id: comment.outputId,
      source_id: comment.sourceId,
      parent_id: comment.parentId,
      anchor_json: comment.anchor ?? null,
      source_revision: comment.sourceRevision,
      body: comment.body,
      author_user_id: comment.authorUserId,
      resolved: false,
      revision: 1,
      mentioned_teammate_id: comment.mentionedTeammateId,
      task_id: comment.taskId,
      created_at: comment.createdAt,
    });

    try {
      await this.executeStatements<BatchItem<"sqlite">>([...effects, statement]);

      return {
        ...comment,
        anchor: comment.anchor ?? null,
        resolved: false,
        revision: 1,
        updatedAt: null,
      };
    } catch (error) {
      const message = getErrorMessage(error);

      if (message.includes("document_access_revoked")) {
        throw new AssistantError("Document access was revoked", ErrorType.FORBIDDEN, 403);
      }

      if (
        message.includes("document_revision_conflict") ||
        message.includes("document_thread_conflict")
      ) {
        throw new AssistantError(
          "The document or thread has changed. Refresh and try again.",
          ErrorType.CONFLICT_ERROR,
          409,
        );
      }

      throw error;
    }
  }

  async resolve(
    subject: DocumentCommentSubject,
    commentId: string,
    revision: number,
    resolved: boolean,
    userId: number,
  ): Promise<DocumentComment> {
    const row = await this.database
      .update(documentComment)
      .set({
        resolved,
        revision: sql`${documentComment.revision} + 1`,
        updated_at: new Date().toISOString(),
      })
      .where(
        and(
          eq(SUBJECT_COLUMNS[subject.type], subject.id),
          eq(documentComment.id, commentId),
          isNull(documentComment.parent_id),
          eq(documentComment.revision, revision),
          this.canResolve(subject, userId),
        ),
      )
      .returning()
      .get();

    if (!row) {
      throw new AssistantError(
        "The thread has changed. Refresh and try again.",
        ErrorType.CONFLICT_ERROR,
        409,
      );
    }

    return formatComment(row);
  }
}

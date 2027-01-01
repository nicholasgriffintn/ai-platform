import {
  reviewPolicySchema,
  pullRequestReviewSchema,
  type ReviewPolicy,
  type PullRequestReview,
} from "@ngriffin_uk/polychat-schemas";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";
import { and, desc, eq, exists, getTableColumns, inArray, sql } from "drizzle-orm";

import { reviewPolicyColumns } from "~/infrastructure/database/accessStorage";
import { BaseRepository } from "~/infrastructure/database/BaseRepository";
import {
  project,
  projectTask,
  projectTaskIntegration,
  providerConnection,
  scopedConfiguration,
} from "~/infrastructure/database/schema";
import { requiredColumn } from "~/infrastructure/database/sql";
import { publishResourceEvent } from "~/modules/sync/application/resource-events";

const externalTaskImportColumns = {
  ...getTableColumns(projectTaskIntegration),
  provider: requiredColumn(projectTaskIntegration.provider),
  account_id: requiredColumn(projectTaskIntegration.account_id),
  external_id: requiredColumn(projectTaskIntegration.external_id),
};

const reviewColumns = {
  ...getTableColumns(projectTaskIntegration),
  target: requiredColumn(projectTaskIntegration.target),
  publication_status: requiredColumn(projectTaskIntegration.publication_status),
};

export interface ExternalTaskImport {
  id: string;
  workspace_id: string;
  project_id: string;
  owner_user_id: number;
  task_id: string;
  source_id: string;
  provider: string;
  account_id: string;
  external_id: string;
}

interface ReviewRow {
  id: string;
  workspace_id: string;
  project_id: string;
  owner_user_id: number;
  task_id: string;
  source_id: string;
  target: string;
  policy_id: string | null;
  policy_revision: string | null;
  publication_status: PullRequestReview["publicationStatus"];
  publication_body: string | null;
  published_url: string | null;
  created_at: string;
}

interface PolicyRow {
  id: string;
  workspace_id: string;
  project_id: string;
  owner_user_id: number;
  provider: string;
  connection_id: string;
  account_id: string;
  repository: string;
  enabled: number;
  token_budget: number;
  revision: string;
}

export class ProjectTaskIntegrationRepository extends BaseRepository {
  async getImport(id: string, projectId: string): Promise<ExternalTaskImport | null> {
    return (
      (await this.database
        .select(externalTaskImportColumns)
        .from(projectTaskIntegration)
        .innerJoin(
          project,
          and(
            eq(project.id, projectTaskIntegration.project_id),
            eq(project.workspace_id, projectTaskIntegration.workspace_id),
          ),
        )
        .where(
          and(
            eq(projectTaskIntegration.kind, "import"),
            eq(projectTaskIntegration.id, id),
            eq(projectTaskIntegration.project_id, projectId),
          ),
        )
        .get()) ?? null
    );
  }

  async recordImport(input: ExternalTaskImport): Promise<boolean> {
    const result = await this.database
      .run(sql`INSERT INTO project_task_integration (kind, id, workspace_id, project_id,
        owner_user_id, task_id, source_id, provider, account_id, external_id)
       SELECT 'import', ${input.id}, p.workspace_id, p.id, ${input.owner_user_id}, t.id, s.id,
         ${input.provider}, ${input.account_id}, ${input.external_id}
       FROM project p JOIN project_task t ON t.project_id = p.id AND t.workspace_id = p.workspace_id
       JOIN resource s ON s.resource_type = 'source' AND s.project_id = p.id
       WHERE p.id = ${input.project_id} AND p.workspace_id = ${input.workspace_id}
         AND t.id = ${input.task_id} AND t.created_by_user_id = ${input.owner_user_id}
         AND s.id = ${input.source_id}
       ON CONFLICT(kind, id) DO NOTHING`);

    return result.meta.changes === 1;
  }

  async getPolicy(id: string, projectId: string): Promise<ReviewPolicy | null> {
    const row = await this.database
      .select(reviewPolicyColumns)
      .from(scopedConfiguration)
      .innerJoin(
        project,
        and(
          eq(project.id, scopedConfiguration.project_id),
          eq(project.workspace_id, scopedConfiguration.workspace_id),
        ),
      )
      .where(
        and(
          eq(scopedConfiguration.kind, "review_policy"),
          eq(scopedConfiguration.id, id),
          eq(scopedConfiguration.project_id, projectId),
        ),
      )
      .get();

    return row ? this.formatPolicy(row) : null;
  }

  async listProjectPolicies(projectId: string): Promise<ReviewPolicy[]> {
    const rows = await this.database
      .select(reviewPolicyColumns)
      .from(scopedConfiguration)
      .innerJoin(
        project,
        and(
          eq(project.id, scopedConfiguration.project_id),
          eq(project.workspace_id, scopedConfiguration.workspace_id),
        ),
      )
      .where(
        and(
          eq(scopedConfiguration.kind, "review_policy"),
          eq(scopedConfiguration.project_id, projectId),
        ),
      )
      .orderBy(
        scopedConfiguration.target_kind,
        scopedConfiguration.target_id,
        scopedConfiguration.owner_user_id,
      );

    return rows.map((row) => this.formatPolicy(row));
  }

  async setPolicy(policy: ReviewPolicy): Promise<void> {
    const result = await this.database
      .run(sql`INSERT INTO scoped_configuration (kind, id, workspace_id, project_id, owner_user_id,
        target_kind, connection_id, account_id, target_id, enabled, payload, revision)
       SELECT 'review_policy', ${policy.id}, p.workspace_id, p.id, c.user_id, c.provider, c.id,
         ${policy.accountId}, ${policy.repository}, ${Number(policy.enabled)},
         json_object('token_budget', ${policy.tokenBudget}), ${policy.revision}
       FROM project p JOIN provider_connection c ON c.id = ${policy.connectionId}
         AND c.user_id = ${policy.ownerUserId} AND c.provider = ${policy.provider}
       WHERE p.id = ${policy.projectId} AND p.workspace_id = ${policy.workspaceId}
         AND (c.status = 'connected' OR ${Number(policy.enabled)} = 0)
       ON CONFLICT(kind, id) DO UPDATE SET enabled = excluded.enabled, payload = excluded.payload, revision = excluded.revision
       WHERE scoped_configuration.workspace_id = excluded.workspace_id
         AND scoped_configuration.project_id = excluded.project_id
         AND scoped_configuration.owner_user_id = excluded.owner_user_id
         AND scoped_configuration.target_kind = excluded.target_kind
         AND scoped_configuration.connection_id = excluded.connection_id
         AND scoped_configuration.account_id = excluded.account_id
         AND scoped_configuration.target_id = excluded.target_id`);

    if (result.meta.changes !== 1) {
      throw new AssistantError(
        "Review policy scope or connection changed",
        ErrorType.CONFLICT_ERROR,
        409,
      );
    }

    await publishResourceEvent(
      { env: this.env },
      { kind: "project", projectId: policy.projectId },
      "project_review.changed",
    );
  }

  async listPolicies(
    provider: string,
    accountId: string,
    repository: string,
  ): Promise<ReviewPolicy[]> {
    const rows = await this.database
      .select(reviewPolicyColumns)
      .from(scopedConfiguration)
      .innerJoin(
        project,
        and(
          eq(project.id, scopedConfiguration.project_id),
          eq(project.workspace_id, scopedConfiguration.workspace_id),
        ),
      )
      .innerJoin(
        providerConnection,
        and(
          eq(providerConnection.id, scopedConfiguration.connection_id),
          eq(providerConnection.user_id, scopedConfiguration.owner_user_id),
          eq(providerConnection.provider, scopedConfiguration.target_kind),
        ),
      )
      .where(
        and(
          eq(scopedConfiguration.kind, "review_policy"),
          eq(scopedConfiguration.target_kind, provider),
          eq(scopedConfiguration.account_id, accountId),
          eq(scopedConfiguration.target_id, repository),
          eq(scopedConfiguration.enabled, true),
          eq(providerConnection.status, "connected"),
        ),
      );

    return rows.map((row) => this.formatPolicy(row));
  }

  private formatPolicy(row: PolicyRow): ReviewPolicy {
    return reviewPolicySchema.parse({
      id: row.id,
      workspaceId: row.workspace_id,
      projectId: row.project_id,
      ownerUserId: row.owner_user_id,
      provider: row.provider,
      connectionId: row.connection_id,
      accountId: row.account_id,
      repository: row.repository,
      enabled: row.enabled === 1,
      tokenBudget: row.token_budget,
      revision: row.revision,
    });
  }

  async getReview(id: string, projectId: string): Promise<PullRequestReview | null> {
    const row = await this.database
      .select(reviewColumns)
      .from(projectTaskIntegration)
      .innerJoin(
        project,
        and(
          eq(project.id, projectTaskIntegration.project_id),
          eq(project.workspace_id, projectTaskIntegration.workspace_id),
        ),
      )
      .where(
        and(
          eq(projectTaskIntegration.kind, "review"),
          eq(projectTaskIntegration.id, id),
          eq(projectTaskIntegration.project_id, projectId),
        ),
      )
      .get();

    return row ? this.formatReview(row) : null;
  }

  async getReviewForTask(taskId: string, projectId: string): Promise<PullRequestReview | null> {
    const row = await this.database
      .select(reviewColumns)
      .from(projectTaskIntegration)
      .innerJoin(
        project,
        and(
          eq(project.id, projectTaskIntegration.project_id),
          eq(project.workspace_id, projectTaskIntegration.workspace_id),
        ),
      )
      .where(
        and(
          eq(projectTaskIntegration.kind, "review"),
          eq(projectTaskIntegration.task_id, taskId),
          eq(projectTaskIntegration.project_id, projectId),
        ),
      )
      .get();

    return row ? this.formatReview(row) : null;
  }

  async listReviews(projectId: string): Promise<PullRequestReview[]> {
    const rows = await this.database
      .select(reviewColumns)
      .from(projectTaskIntegration)
      .innerJoin(
        project,
        and(
          eq(project.id, projectTaskIntegration.project_id),
          eq(project.workspace_id, projectTaskIntegration.workspace_id),
        ),
      )
      .where(
        and(
          eq(projectTaskIntegration.kind, "review"),
          eq(projectTaskIntegration.project_id, projectId),
        ),
      )
      .orderBy(desc(projectTaskIntegration.created_at))
      .limit(100);

    return rows.map((row) => this.formatReview(row));
  }

  private formatReview(row: ReviewRow): PullRequestReview {
    return pullRequestReviewSchema.parse({
      id: row.id,
      workspaceId: row.workspace_id,
      projectId: row.project_id,
      ownerUserId: row.owner_user_id,
      taskId: row.task_id,
      sourceId: row.source_id,
      target: safeParseJson(row.target),
      policyId: row.policy_id,
      policyRevision: row.policy_revision,
      publicationStatus: row.publication_status,
      publishedUrl: row.published_url,
      createdAt: row.created_at,
    });
  }

  async recordReview(
    review: Omit<PullRequestReview, "publicationStatus" | "publishedUrl" | "createdAt">,
  ): Promise<boolean> {
    const result = await this.database
      .run(sql`INSERT INTO project_task_integration (kind, id, workspace_id, project_id,
        owner_user_id, task_id, source_id, target, policy_id, policy_revision)
       SELECT 'review', ${review.id}, p.workspace_id, p.id, ${review.ownerUserId}, t.id, s.id,
         ${JSON.stringify(review.target)}, ${review.policyId}, ${review.policyRevision}
       FROM project p JOIN project_task t ON t.project_id = p.id AND t.workspace_id = p.workspace_id
       JOIN resource s ON s.resource_type = 'source' AND s.project_id = p.id
       WHERE p.id = ${review.projectId} AND p.workspace_id = ${review.workspaceId}
         AND t.id = ${review.taskId} AND t.created_by_user_id = ${review.ownerUserId}
         AND s.id = ${review.sourceId}
       ON CONFLICT(kind, id) DO NOTHING`);

    if (result.meta.changes === 1) {
      await publishResourceEvent(
        { env: this.env },
        { kind: "project", projectId: review.projectId },
        "project_review.changed",
      );
    }

    return result.meta.changes === 1;
  }

  async claimPublication(
    id: string,
    projectId: string,
    completionId: string,
    body: string,
  ): Promise<boolean> {
    const result = await this.database
      .update(projectTaskIntegration)
      .set({ publication_status: "publishing", publication_body: body })
      .where(
        and(
          eq(projectTaskIntegration.kind, "review"),
          eq(projectTaskIntegration.id, id),
          eq(projectTaskIntegration.project_id, projectId),
          eq(projectTaskIntegration.publication_status, "unpublished"),
          exists(
            this.database
              .select({ found: sql`1` })
              .from(projectTask)
              .where(
                and(
                  eq(projectTask.id, projectTaskIntegration.task_id),
                  eq(projectTask.project_id, projectTaskIntegration.project_id),
                  eq(projectTask.workspace_id, projectTaskIntegration.workspace_id),
                  inArray(projectTask.status, ["review", "done"]),
                  sql`json_extract(${projectTask.completions}, '$[#-1].id') = ${completionId}`,
                ),
              ),
          ),
        ),
      );

    if (result.meta.changes === 1) {
      await publishResourceEvent(
        { env: this.env },
        { kind: "project", projectId: projectId },
        "project_review.changed",
      );
    }

    return result.meta.changes === 1;
  }

  async settlePublication(id: string, projectId: string, url: string | null): Promise<void> {
    await this.database
      .update(projectTaskIntegration)
      .set({ publication_status: url ? "published" : "unknown", published_url: url })
      .where(
        and(
          eq(projectTaskIntegration.kind, "review"),
          eq(projectTaskIntegration.id, id),
          eq(projectTaskIntegration.project_id, projectId),
          inArray(projectTaskIntegration.publication_status, ["publishing", "unknown"]),
        ),
      );
    await publishResourceEvent(
      { env: this.env },
      { kind: "project", projectId: projectId },
      "project_review.changed",
    );
  }

  async releasePublication(id: string, projectId: string, body: string): Promise<void> {
    await this.database
      .update(projectTaskIntegration)
      .set({ publication_status: "unpublished", publication_body: null })
      .where(
        and(
          eq(projectTaskIntegration.kind, "review"),
          eq(projectTaskIntegration.id, id),
          eq(projectTaskIntegration.project_id, projectId),
          eq(projectTaskIntegration.publication_status, "publishing"),
          eq(projectTaskIntegration.publication_body, body),
        ),
      );
    await publishResourceEvent(
      { env: this.env },
      { kind: "project", projectId: projectId },
      "project_review.changed",
    );
  }

  async getPublicationBody(id: string, projectId: string): Promise<string | null> {
    const row = await this.database
      .select({ publication_body: projectTaskIntegration.publication_body })
      .from(projectTaskIntegration)
      .where(
        and(
          eq(projectTaskIntegration.kind, "review"),
          eq(projectTaskIntegration.id, id),
          eq(projectTaskIntegration.project_id, projectId),
        ),
      )
      .get();

    return row?.publication_body ?? null;
  }
}

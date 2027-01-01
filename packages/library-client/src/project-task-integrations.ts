import {
  issuePreviewResponseSchema,
  projectIssueImportResponseSchema,
  projectReviewListResponseSchema,
  projectTaskReviewResponseSchema,
  reviewPolicyResponseSchema,
  createPullRequestReviewResponseSchema,
  preparedReviewPublicationSchema,
  publishedReviewResponseSchema,
  type IssueLocator,
  type ImportProjectIssueInput,
  type PullRequestLocator,
  type ReviewPolicyInput,
  type PublishPullRequestReviewInput,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "./openapi-client.js";

export async function previewProjectIssue(projectId: string, locator: IssueLocator) {
  return issuePreviewResponseSchema.parse(
    await requestApi("post", "/projects/{project_id}/imports", {
      path: { project_id: projectId },
      body: { locator },
    }),
  );
}

export async function importProjectIssue(projectId: string, input: ImportProjectIssueInput) {
  return projectIssueImportResponseSchema.parse(
    await requestApi("post", "/projects/{project_id}/imports", {
      path: { project_id: projectId },
      body: input,
    }),
  );
}

export async function listProjectReviews(projectId: string) {
  return projectReviewListResponseSchema.parse(
    await requestApi("get", "/projects/{project_id}/reviews", { path: { project_id: projectId } }),
  );
}

export async function getProjectTaskReview(projectId: string, taskId: string) {
  return projectTaskReviewResponseSchema.parse(
    await requestApi("get", "/projects/{project_id}/tasks/{task_id}/review", {
      path: { project_id: projectId, task_id: taskId },
    }),
  );
}

export async function setProjectReviewPolicy(projectId: string, input: ReviewPolicyInput) {
  return reviewPolicyResponseSchema.parse(
    await requestApi("patch", "/projects/{project_id}/review_policy", {
      path: { project_id: projectId },
      body: input,
    }),
  );
}

export async function startPullRequestReview(projectId: string, locator: PullRequestLocator) {
  return createPullRequestReviewResponseSchema.parse(
    await requestApi("post", "/projects/{project_id}/reviews", {
      path: { project_id: projectId },
      body: locator,
    }),
  );
}

export async function prepareReviewPublication(projectId: string, reviewId: string) {
  return preparedReviewPublicationSchema.parse(
    await requestApi("post", "/projects/{project_id}/reviews/{review_id}/prepare_publication", {
      path: { project_id: projectId, review_id: reviewId },
    }),
  );
}

export async function publishPullRequestReview(
  projectId: string,
  reviewId: string,
  input: PublishPullRequestReviewInput,
) {
  return publishedReviewResponseSchema.parse(
    await requestApi("post", "/projects/{project_id}/reviews/{review_id}/publish", {
      path: { project_id: projectId, review_id: reviewId },
      body: input,
    }),
  );
}

export async function reconcileReviewPublication(projectId: string, reviewId: string) {
  return publishedReviewResponseSchema.parse(
    await requestApi("post", "/projects/{project_id}/reviews/{review_id}/check_publication", {
      path: { project_id: projectId, review_id: reviewId },
    }),
  );
}

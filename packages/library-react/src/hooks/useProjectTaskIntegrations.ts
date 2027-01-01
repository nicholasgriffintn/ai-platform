import {
  importProjectIssue,
  listProjectReviews,
  getProjectTaskReview,
  prepareReviewPublication,
  previewProjectIssue,
  publishPullRequestReview,
  reconcileReviewPublication,
  setProjectReviewPolicy,
  startPullRequestReview,
  useChatStore,
} from "@ngriffin_uk/polychat-library-client";
import type {
  ReviewPolicyInput,
  ImportProjectIssueInput,
  IssueLocator,
  PullRequestLocator,
  PublishPullRequestReviewInput,
} from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, queryOptions } from "@tanstack/react-query";

import { useLiveOrPoll } from "../sync/live-or-poll.js";
import { OUTPUT_QUERY_KEYS } from "./useOutputs.js";
import {
  projectTaskDetailQueryPrefix,
  projectTasksQueryKey,
  TASK_ATTENTION_QUERY_KEY,
} from "./useProjectTasks.js";
import { SOURCE_QUERY_KEYS } from "./useSources.js";

export const projectTaskReviewQueryOptions = (projectId: string, taskId: string) =>
  queryOptions({
    queryKey: ["project-task-pr-review", projectId, taskId],
    queryFn: () => getProjectTaskReview(projectId, taskId),
  });

export function useProjectTaskReview(projectId: string, taskId: string) {
  const liveOrPoll = useLiveOrPoll();
  const isAuthenticated = useChatStore((state) => state.isAuthenticated);
  const isPro = useChatStore((state) => state.isPro);

  return useQuery({
    ...projectTaskReviewQueryOptions(projectId, taskId),
    enabled: Boolean(projectId && taskId) && isAuthenticated && isPro,
    refetchInterval: (query) => liveOrPoll(query, 30_000, "project_review.changed"),
    refetchIntervalInBackground: false,
  });
}

export const projectReviewsQueryOptions = (projectId: string) =>
  queryOptions({
    queryKey: ["project-pr-reviews", projectId],
    queryFn: () => listProjectReviews(projectId),
  });

export function useProjectReviews(projectId: string) {
  const liveOrPoll = useLiveOrPoll();
  const isAuthenticated = useChatStore((state) => state.isAuthenticated);
  const isPro = useChatStore((state) => state.isPro);

  return useQuery({
    ...projectReviewsQueryOptions(projectId),
    enabled: Boolean(projectId) && isAuthenticated && isPro,
    refetchInterval: (query) => liveOrPoll(query, 30_000, "project_review.changed"),
    refetchIntervalInBackground: false,
  });
}

export function useProjectTaskIntegrations(projectId: string) {
  const refreshReviewsKeys = [
    ["project-pr-reviews", projectId],
    ["project-task-pr-review", projectId],
  ];
  const refreshIntakeKeys = [
    projectTasksQueryKey(projectId),
    projectTaskDetailQueryPrefix(projectId),
    TASK_ATTENTION_QUERY_KEY,
    SOURCE_QUERY_KEYS.all,
  ];
  const preview = useMutation({
    mutationFn: (locator: IssueLocator) => previewProjectIssue(projectId, locator),
  });
  const importIssue = useMutation({
    mutationFn: (input: ImportProjectIssueInput) => importProjectIssue(projectId, input),
    meta: { invalidates: refreshIntakeKeys, invalidateOn: "settled", awaitInvalidation: true },
  });
  const savePolicy = useMutation({
    mutationFn: (input: ReviewPolicyInput) => setProjectReviewPolicy(projectId, input),
    meta: { invalidates: refreshReviewsKeys, invalidateOn: "settled", awaitInvalidation: true },
  });
  const startReview = useMutation({
    mutationFn: (locator: PullRequestLocator) => startPullRequestReview(projectId, locator),
    meta: {
      invalidates: [...refreshIntakeKeys, ...refreshReviewsKeys],
      invalidateOn: "settled",
      awaitInvalidation: true,
    },
  });
  const prepare = useMutation({
    mutationFn: (reviewId: string) => prepareReviewPublication(projectId, reviewId),
    meta: {
      invalidates: [OUTPUT_QUERY_KEYS.listsByProject(projectId)],
      invalidateOn: "settled",
      awaitInvalidation: true,
    },
  });
  const publish = useMutation({
    mutationFn: ({ reviewId, input }: { reviewId: string; input: PublishPullRequestReviewInput }) =>
      publishPullRequestReview(projectId, reviewId, input),
    meta: {
      invalidates: [...refreshReviewsKeys, OUTPUT_QUERY_KEYS.listsByProject(projectId)],
      invalidateOn: "settled",
      awaitInvalidation: true,
    },
  });
  const checkPublication = useMutation({
    mutationFn: (reviewId: string) => reconcileReviewPublication(projectId, reviewId),
    meta: { invalidates: refreshReviewsKeys, invalidateOn: "settled", awaitInvalidation: true },
  });

  return {
    preview,
    importIssue,
    savePolicy,
    startReview,
    prepare,
    publish,
    checkPublication,
  };
}

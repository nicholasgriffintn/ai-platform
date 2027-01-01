import {
  addCollectionOutputs,
  createOutput,
  createOutputShare,
  deleteOutput,
  describeOutputDocument,
  exportOutputContent,
  formatOutputDocument,
  getOutput,
  getOutputHistory,
  listCollectionOutputs,
  listOutputReviews,
  listOutputs,
  listOutputShares,
  revokeOutputShare,
  requestOutputReview,
  restoreOutputRevision,
  updateOutput,
} from "@ngriffin_uk/polychat-library-client";
import {
  buildDocumentContent,
  type CreateOutputInput,
  type DocumentMetadata,
} from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, queryOptions } from "@tanstack/react-query";

import { type MutationErrorToast, typedMutationOptions } from "../lib/mutations/mutation-meta.js";

export const OUTPUT_QUERY_KEYS = {
  all: ["outputs"] as const,
  listsByProject: (projectId?: string) => ["outputs", "list", projectId] as const,
  list: (projectId?: string, capabilityId?: string) =>
    ["outputs", "list", projectId, capabilityId] as const,
  detail: (outputId: string | null) => ["outputs", "detail", outputId] as const,
  collection: (collectionId: string) => ["outputs", "collection", collectionId] as const,
  history: (outputId: string | null) => ["outputs", "history", outputId] as const,
  shares: (outputId: string | null) => ["outputs", "shares", outputId] as const,
  reviews: (outputId: string | null) => ["outputs", "reviews", outputId] as const,
};

export const outputsQueryOptions = (projectId?: string, capabilityId?: string) =>
  queryOptions({
    queryKey: OUTPUT_QUERY_KEYS.list(projectId, capabilityId),
    queryFn: () => listOutputs({ projectId, capabilityId }),
  });

export function useOutputs(
  projectId?: string,
  capabilityId?: string,
  options?: { enabled?: boolean },
) {
  return useQuery({
    ...outputsQueryOptions(projectId, capabilityId),
    enabled: options?.enabled ?? true,
  });
}

export const collectionOutputsQueryOptions = (collectionId: string | undefined) =>
  queryOptions({
    queryKey: OUTPUT_QUERY_KEYS.collection(collectionId ?? ""),
    queryFn: () => listCollectionOutputs(collectionId ?? ""),
  });

export function useCollectionOutputs(collectionId: string | undefined) {
  return useQuery({
    ...collectionOutputsQueryOptions(collectionId),
    enabled: Boolean(collectionId),
  });
}

export function useAddOutputToCollection() {
  return useMutation({
    mutationFn: ({ collectionId, outputId }: { collectionId: string; outputId: string }) =>
      addCollectionOutputs(collectionId, [outputId]),
    meta: {
      invalidates: [OUTPUT_QUERY_KEYS.all, ["sources", "collections"]],
      awaitInvalidation: true,
    },
  });
}

export const outputQueryOptions = (outputId: string | null) =>
  queryOptions({
    queryKey: OUTPUT_QUERY_KEYS.detail(outputId),
    queryFn: () => (outputId ? getOutput(outputId) : Promise.reject(new Error("No output ID"))),
  });

export function useOutput(outputId: string | null) {
  return useQuery({ ...outputQueryOptions(outputId), enabled: Boolean(outputId) });
}

export const outputHistoryQueryOptions = (outputId: string | null) =>
  queryOptions({
    queryKey: OUTPUT_QUERY_KEYS.history(outputId),
    queryFn: () =>
      outputId ? getOutputHistory(outputId) : Promise.reject(new Error("No output ID")),
  });

export function useOutputHistory(outputId: string | null) {
  return useQuery({ ...outputHistoryQueryOptions(outputId), enabled: Boolean(outputId) });
}

export const outputReviewsQueryOptions = (outputId: string | null) =>
  queryOptions({
    queryKey: OUTPUT_QUERY_KEYS.reviews(outputId),
    queryFn: () =>
      outputId ? listOutputReviews(outputId) : Promise.reject(new Error("No output ID")),
  });

export function useOutputReviews(outputId: string | null) {
  return useQuery({ ...outputReviewsQueryOptions(outputId), enabled: Boolean(outputId) });
}

export function useRequestOutputReview() {
  return useMutation(
    typedMutationOptions({
      mutationFn: (outputId: string) => requestOutputReview(outputId),
      meta: {
        invalidates: (_variables, review) => [OUTPUT_QUERY_KEYS.reviews(review.outputId)],
        awaitInvalidation: true,
      },
    }),
  );
}

export function useRestoreOutputRevision({ errorToast }: { errorToast?: MutationErrorToast } = {}) {
  return useMutation(
    typedMutationOptions({
      mutationFn: ({
        outputId,
        revision,
        expectedRevision,
      }: {
        outputId: string;
        revision: number;
        expectedRevision: number;
      }) => restoreOutputRevision(outputId, revision, expectedRevision),
      meta: {
        errorToast,
        invalidates: (variables) => [
          OUTPUT_QUERY_KEYS.detail(variables.outputId),
          OUTPUT_QUERY_KEYS.history(variables.outputId),
          OUTPUT_QUERY_KEYS.all,
        ],
        invalidateOn: "settled",
        awaitInvalidation: true,
      },
    }),
  );
}

export function useOutputMutations() {
  const invalidateKeys = [OUTPUT_QUERY_KEYS.all];

  return {
    create: useMutation({
      mutationFn: (input: CreateOutputInput) => createOutput(input),
      meta: { invalidates: invalidateKeys, awaitInvalidation: true },
    }),
    rename: useMutation({
      mutationFn: ({
        outputId,
        title,
        expectedRevision,
      }: {
        outputId: string;
        title: string;
        expectedRevision: number;
      }) => updateOutput(outputId, { title, expectedRevision }),
      meta: { invalidates: invalidateKeys, awaitInvalidation: true },
    }),
    remove: useMutation({
      mutationFn: deleteOutput,
      meta: { invalidates: invalidateKeys, awaitInvalidation: true },
    }),
  };
}

export function useSaveDocumentRevision() {
  return useMutation(
    typedMutationOptions({
      mutationFn: ({
        outputId,
        body,
        expectedRevision,
        metadata,
      }: {
        outputId: string;
        body: string;
        expectedRevision: number;
        metadata?: DocumentMetadata;
      }) =>
        updateOutput(outputId, {
          content: buildDocumentContent(body, metadata),
          expectedRevision,
        }),
      meta: {
        invalidates: (variables) => [
          OUTPUT_QUERY_KEYS.detail(variables.outputId),
          OUTPUT_QUERY_KEYS.history(variables.outputId),
          OUTPUT_QUERY_KEYS.all,
        ],
        invalidateOn: "settled",
        awaitInvalidation: true,
      },
    }),
  );
}

export function useFormatDocument() {
  return useMutation({
    mutationFn: ({ outputId, prompt }: { outputId: string; prompt?: string }) =>
      formatOutputDocument(outputId, prompt),
  });
}

export function useDescribeDocument() {
  return useMutation(
    typedMutationOptions({
      mutationFn: ({
        outputId,
        expectedRevision,
      }: {
        outputId: string;
        expectedRevision: number;
      }) => describeOutputDocument(outputId, expectedRevision),
      meta: {
        invalidates: ({ outputId }) => [
          OUTPUT_QUERY_KEYS.detail(outputId),
          OUTPUT_QUERY_KEYS.history(outputId),
        ],
        invalidateOn: "settled",
        awaitInvalidation: true,
      },
    }),
  );
}

export function useExportOutput() {
  return useMutation({
    mutationFn: ({ outputId }: { outputId: string }) => exportOutputContent(outputId),
  });
}

export const outputSharesQueryOptions = (outputId: string | null) =>
  queryOptions({
    queryKey: OUTPUT_QUERY_KEYS.shares(outputId),
    queryFn: () =>
      outputId ? listOutputShares(outputId) : Promise.reject(new Error("No output ID")),
  });

export function useOutputShares(outputId: string | null) {
  return useQuery({ ...outputSharesQueryOptions(outputId), enabled: Boolean(outputId) });
}

export function useCreateOutputShare() {
  return useMutation(
    typedMutationOptions({
      mutationFn: ({ outputId, expiresAt }: { outputId: string; expiresAt?: string | null }) =>
        createOutputShare(outputId, expiresAt),
      meta: {
        invalidates: (variables) => [OUTPUT_QUERY_KEYS.shares(variables.outputId)],
        awaitInvalidation: true,
      },
    }),
  );
}

export function useRevokeOutputShare() {
  return useMutation(
    typedMutationOptions({
      mutationFn: ({ outputId, shareId }: { outputId: string; shareId: string }) =>
        revokeOutputShare(outputId, shareId),
      meta: {
        invalidates: (variables) => [OUTPUT_QUERY_KEYS.shares(variables.outputId)],
        awaitInvalidation: true,
      },
    }),
  );
}

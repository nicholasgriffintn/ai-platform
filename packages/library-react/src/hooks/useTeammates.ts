import { apiService } from "@ngriffin_uk/polychat-library-client";
import type {
  TeammateResponse,
  HireTeammateInput,
  RecordTeammateFeedbackInput,
  UpdateTeammateInput,
} from "@ngriffin_uk/polychat-schemas";
import type { TeammateFormData } from "@ngriffin_uk/polychat-utility-react";
import { useMutation, useQuery, queryOptions } from "@tanstack/react-query";
import { useMemo } from "react";

import { useCanAccessProFeatures } from "./useCanAccessProFeatures.js";
import { CAPABILITY_CATALOG_QUERY_KEY } from "./useCapabilityCatalog.js";

export const TEAMMATES_QUERY_KEYS = {
  all: ["teammates"],
  detail: (teammateId: string) => ["teammates", teammateId],
} as const;

const TEAMMATE_CHANGE_KEYS = [TEAMMATES_QUERY_KEYS.all, CAPABILITY_CATALOG_QUERY_KEY];

export const teammateQueryOptions = (teammateId?: string) =>
  queryOptions<TeammateResponse>({
    queryKey: TEAMMATES_QUERY_KEYS.detail(teammateId ?? ""),
    queryFn: () => apiService.getTeammate(teammateId ?? ""),
    staleTime: 1000 * 60,
  });

export function useTeammate(teammateId?: string) {
  const canAccessProFeatures = useCanAccessProFeatures();

  return useQuery({
    ...teammateQueryOptions(teammateId),
    enabled: canAccessProFeatures && Boolean(teammateId),
  });
}

export function useRecordTeammateFeedback() {
  return useMutation<void, Error, { teammateId: string; input: RecordTeammateFeedbackInput }>({
    mutationFn: ({ teammateId, input }) => apiService.recordTeammateFeedback(teammateId, input),
    meta: { invalidates: TEAMMATE_CHANGE_KEYS },
  });
}

export function usePublishTeammateToWorkspace() {
  return useMutation<TeammateResponse, Error, { teammateId: string; workspaceId: string }>({
    mutationFn: ({ teammateId, workspaceId }) =>
      apiService.publishTeammateToWorkspace(teammateId, workspaceId),
    meta: { invalidates: TEAMMATE_CHANGE_KEYS },
  });
}

export const teammatesQueryOptions = () =>
  queryOptions<TeammateResponse[]>({
    queryKey: TEAMMATES_QUERY_KEYS.all,
    queryFn: () => apiService.listTeammates(),
    staleTime: 1000 * 60,
  });

export function useTeammates({ enabled = true }: { enabled?: boolean } = {}) {
  const canAccessProFeatures = useCanAccessProFeatures();

  const teammatesQuery = useQuery({
    ...teammatesQueryOptions(),
    enabled: canAccessProFeatures && enabled,
  });
  const teammates = useMemo(
    () => (canAccessProFeatures && enabled ? (teammatesQuery.data ?? []) : []),
    [canAccessProFeatures, enabled, teammatesQuery.data],
  );

  const createMutation = useMutation<TeammateResponse, Error, TeammateFormData>({
    mutationFn: (data) => apiService.createTeammate(data),
    meta: { invalidates: TEAMMATE_CHANGE_KEYS },
  });

  const hireMutation = useMutation<TeammateResponse, Error, HireTeammateInput>({
    mutationFn: (data) => apiService.hireTeammate(data),
    meta: {
      invalidates: [...TEAMMATE_CHANGE_KEYS, CAPABILITY_CATALOG_QUERY_KEY],
      awaitInvalidation: true,
    },
  });

  const updateMutation = useMutation<
    TeammateResponse,
    Error,
    { id: string; data: UpdateTeammateInput }
  >({
    mutationFn: ({ id, data }) => apiService.updateTeammate(id, data),
    meta: { invalidates: TEAMMATE_CHANGE_KEYS },
  });

  const deleteMutation = useMutation<void, Error, string>({
    mutationFn: (teammateId) => apiService.deleteTeammate(teammateId),
    meta: {
      invalidates: [...TEAMMATE_CHANGE_KEYS, CAPABILITY_CATALOG_QUERY_KEY],
      awaitInvalidation: true,
    },
  });

  return {
    teammates,
    isLoadingTeammates: canAccessProFeatures && enabled ? teammatesQuery.isLoading : false,
    createTeammate: createMutation.mutateAsync,
    isCreatingTeammate: createMutation.isPending,
    hireTeammate: hireMutation.mutateAsync,
    isHiringTeammate: hireMutation.isPending,
    hireTeammateError: hireMutation.error,
    resetHireTeammate: hireMutation.reset,
    updateTeammate: updateMutation.mutateAsync,
    isUpdatingTeammate: updateMutation.isPending,
    deleteTeammate: deleteMutation.mutate,
    deleteTeammateAsync: deleteMutation.mutateAsync,
    deleteTeammateError: deleteMutation.error,
    deletingTeammateId: deleteMutation.isPending ? deleteMutation.variables : undefined,
    isDeletingTeammate: deleteMutation.isPending,
    resetTeammateDeletion: deleteMutation.reset,
  };
}

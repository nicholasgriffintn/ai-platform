import {
  getModelChoices,
  suggestModelChoices,
  updateModelChoices,
} from "@ngriffin_uk/polychat-library-client";
import type {
  SuggestSystemModelChoicesInput,
  UpdateSystemModelChoicesInput,
} from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";

import { MODELS_QUERY_KEY } from "./useModels.js";

export function modelChoicesQueryKey(workspaceId?: string) {
  return [MODELS_QUERY_KEY, "choices", workspaceId ?? "personal"] as const;
}

export const modelChoicesQueryOptions = (workspaceId?: string) =>
  queryOptions({
    queryKey: modelChoicesQueryKey(workspaceId),
    queryFn: () => getModelChoices(workspaceId),
    staleTime: 1000 * 30,
  });

export function useModelChoices(workspaceId?: string) {
  return useQuery(modelChoicesQueryOptions(workspaceId));
}

export function useUpdateModelChoices(workspaceId?: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: Omit<UpdateSystemModelChoicesInput, "workspace_id">) =>
      updateModelChoices({ ...input, ...(workspaceId ? { workspace_id: workspaceId } : {}) }),
    onSuccess: (response) => {
      queryClient.setQueryData(modelChoicesQueryKey(workspaceId), response);
    },
  });
}

export function useSuggestModelChoices(workspaceId?: string) {
  return useMutation({
    mutationFn: (input: Omit<SuggestSystemModelChoicesInput, "workspace_id">) =>
      suggestModelChoices({ ...input, ...(workspaceId ? { workspace_id: workspaceId } : {}) }),
    meta: {
      errorToast: (error) => ({
        message: "Couldn't work out suggestions",
        description: error.message,
      }),
    },
  });
}

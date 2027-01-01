import { apiService } from "@ngriffin_uk/polychat-library-client";
import type { TeammateContext } from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";

import { typedMutationOptions } from "../lib/mutations/mutation-meta.js";
import { teammateContextQueryKey } from "./useTeammateContexts.js";

export const teammateContextSpendQueryKey = (contextId: string) =>
  ["teammate-context-spend", contextId] as const;

export const teammateContextSpendQueryOptions = (contextId: string | undefined) =>
  queryOptions({
    queryKey: teammateContextSpendQueryKey(contextId ?? ""),
    queryFn: () => apiService.getTeammateContextSpend(contextId ?? ""),
    staleTime: 60 * 1000,
  });

export function useTeammateContextSpend(contextId: string | undefined) {
  return useQuery({ ...teammateContextSpendQueryOptions(contextId), enabled: Boolean(contextId) });
}

export function useUpdateTeammateContextBudget() {
  const queryClient = useQueryClient();

  return useMutation(
    typedMutationOptions<
      TeammateContext,
      Error,
      { contextId: string; monthlyCreditCapMicros: number | null }
    >({
      mutationFn: ({ contextId, monthlyCreditCapMicros }) =>
        apiService.updateTeammateContextBudget(contextId, monthlyCreditCapMicros),
      onSuccess: (updated) => {
        queryClient.setQueryData<TeammateContext[]>(
          teammateContextQueryKey(updated.teammateId),
          (current = []) => current.map((item) => (item.id === updated.id ? updated : item)),
        );
      },
      meta: { invalidates: (_variables, updated) => [teammateContextSpendQueryKey(updated.id)] },
    }),
  );
}

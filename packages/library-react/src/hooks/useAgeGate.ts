import {
  confirmAge,
  getAgeGate,
  useAgeGatePromptStore,
  useChatStore,
} from "@ngriffin_uk/polychat-library-client";
import { useMutation, useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";
import { useCallback } from "react";

export const AGE_GATE_QUERY_KEY = ["auth", "age"] as const;

export const ageGateQueryOptions = (userId: number | null) =>
  queryOptions({
    queryKey: [...AGE_GATE_QUERY_KEY, userId],
    queryFn: getAgeGate,
    staleTime: Number.POSITIVE_INFINITY,
  });

export function useAgeGate() {
  const queryClient = useQueryClient();
  const userId = useChatStore((state) => state.user?.id ?? null);
  const query = useQuery(ageGateQueryOptions(userId));

  const confirmation = useMutation({
    mutationFn: confirmAge,
    onSuccess: (response) => {
      queryClient.setQueryData(ageGateQueryOptions(userId).queryKey, response);
    },
  });

  return {
    status: query.data?.status,
    confirm: confirmation.mutateAsync,
    isConfirming: confirmation.isPending,
    confirmError: confirmation.error,
    resetConfirmError: confirmation.reset,
  };
}

export function useEnsureAgeConfirmed() {
  const queryClient = useQueryClient();
  const userId = useChatStore((state) => state.user?.id ?? null);

  return useCallback(async () => {
    const response = await queryClient.fetchQuery(ageGateQueryOptions(userId)).catch(() => null);

    if (!response || response.status === "not_required" || response.status === "adult") {
      return true;
    }

    return useAgeGatePromptStore.getState().requestConfirmation();
  }, [queryClient, userId]);
}

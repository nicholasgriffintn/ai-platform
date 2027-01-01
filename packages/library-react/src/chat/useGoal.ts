import { apiService, useChatStore } from "@ngriffin_uk/polychat-library-client";
import type { Goal } from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";
import { useCallback } from "react";

import { useLiveOrPoll } from "../sync/live-or-poll.js";

export const GOAL_QUERY_KEY = "goal";
const ACTIVE_GOAL_REFETCH_MS = 2_000;

export function goalRefetchInterval(goal: Pick<Goal, "status"> | null | undefined): number | false {
  return goal?.status === "active" ? ACTIVE_GOAL_REFETCH_MS : false;
}

export const goalQueryOptions = (conversationId?: string) =>
  queryOptions<Goal | null>({
    queryKey: [GOAL_QUERY_KEY, conversationId],
    queryFn: () => apiService.getConversationGoal(conversationId as string),
    retry: false,
    staleTime: 15_000,
  });

export function useGoal(
  conversationId?: string,
  options?: { enabled?: boolean; refetchInterval?: number },
) {
  const liveOrPoll = useLiveOrPoll();
  const queryClient = useQueryClient();
  const isPro = useChatStore((state) => state.isPro);
  const isAuthenticated = useChatStore((state) => state.isAuthenticated);
  const isLocalModel = useChatStore((state) => state.computeSite !== "hosted");
  const isAwaitingRemoteConversation = useChatStore((state) =>
    Boolean(conversationId && state.locallyCreatedConversationIds[conversationId]),
  );
  const enabled =
    Boolean(conversationId) &&
    !isAwaitingRemoteConversation &&
    !isLocalModel &&
    isPro &&
    isAuthenticated &&
    options?.enabled !== false;

  const query = useQuery({
    ...goalQueryOptions(conversationId),
    enabled,
    refetchInterval: (activeQuery) =>
      liveOrPoll(
        activeQuery,
        options?.refetchInterval ??
          ((currentQuery) => goalRefetchInterval(currentQuery.state.data)),
        "goal.changed",
      ),
    refetchIntervalInBackground: true,
  });

  const writeGoal = useCallback(
    (goal: Goal | null) => {
      queryClient.setQueryData([GOAL_QUERY_KEY, conversationId], goal);
    },
    [conversationId, queryClient],
  );

  const setGoal = useMutation({
    mutationFn: (objective: string) =>
      apiService.setConversationGoal(conversationId as string, objective),
    onSuccess: writeGoal,
    meta: { errorToast: "Could not update the goal" },
  });

  const updateGoal = useMutation({
    mutationFn: (status: "active" | "paused" | "cleared") =>
      apiService.updateConversationGoal(conversationId as string, status),
    onSuccess: (goal) => writeGoal(goal?.status === "cleared" ? null : goal),
    meta: { errorToast: "Could not update the goal" },
  });

  return {
    goal: query.data ?? null,
    isLoadingGoal: query.isLoading,
    canUseGoals: isPro && isAuthenticated && !isLocalModel,
    setGoal,
    updateGoal,
    writeGoal,
  };
}

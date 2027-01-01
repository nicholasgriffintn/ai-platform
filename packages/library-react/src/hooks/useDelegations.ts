import {
  ApiError,
  cancelConversationDelegations,
  listConversationHandles,
  listConversationDelegations,
  revokeConversationHandle,
  useChatStore,
} from "@ngriffin_uk/polychat-library-client";
import { useMutation, useQuery, queryOptions } from "@tanstack/react-query";

import { typedMutationOptions } from "../lib/mutations/mutation-meta.js";
import { useLiveOrPoll } from "../sync/live-or-poll.js";

export const conversationDelegationsQueryKey = (conversationId: string) =>
  ["conversation-delegations", conversationId] as const;
export const conversationHandlesQueryKey = ["conversation-handles"] as const;

export const delegationsQueryOptions = (conversationId: string) =>
  queryOptions({
    queryKey: conversationDelegationsQueryKey(conversationId),
    queryFn: () => listConversationDelegations(conversationId),
    retry: (failureCount, error) => {
      if (error instanceof ApiError && error.status === 404) {
        return false;
      }

      return failureCount < 2;
    },
  });

export function useDelegations(conversationId: string) {
  const liveOrPoll = useLiveOrPoll();
  const isAwaitingRemoteConversation = useChatStore((state) =>
    Boolean(conversationId && state.locallyCreatedConversationIds[conversationId]),
  );

  return useQuery({
    ...delegationsQueryOptions(conversationId),
    enabled: Boolean(conversationId) && !isAwaitingRemoteConversation,
    refetchInterval: (query) => liveOrPoll(query, 2_000, "delegation.changed"),
    refetchIntervalInBackground: true,
  });
}

export function useCancelDelegations() {
  return useMutation(
    typedMutationOptions({
      mutationFn: cancelConversationDelegations,
      meta: {
        invalidates: (conversationId) => [conversationDelegationsQueryKey(conversationId)],
        awaitInvalidation: true,
      },
    }),
  );
}

export const conversationHandlesQueryOptions = () =>
  queryOptions({ queryKey: conversationHandlesQueryKey, queryFn: listConversationHandles });

export function useConversationHandles(enabled = true) {
  const handles = useQuery({ ...conversationHandlesQueryOptions(), enabled });
  const revoke = useMutation({
    mutationFn: revokeConversationHandle,
    meta: { invalidates: [conversationHandlesQueryKey], awaitInvalidation: true },
  });

  return { ...handles, revoke };
}

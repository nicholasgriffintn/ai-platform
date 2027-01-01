import { apiService, CHATS_QUERY_KEY, useChatStore } from "@ngriffin_uk/polychat-library-client";
import type { QueuedChatMessage, QueuedChatRequest } from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";

export function queuedFollowUpsQueryKey(conversationId: string | undefined) {
  return [CHATS_QUERY_KEY, conversationId, "queued-messages"] as const;
}

function requireConversationId(conversationId: string | undefined): string {
  if (!conversationId) {
    throw new Error("Open a saved conversation before queueing a message");
  }

  return conversationId;
}

export const queuedFollowUpsQueryOptions = (conversationId: string | undefined) =>
  queryOptions<QueuedChatMessage[]>({
    queryKey: queuedFollowUpsQueryKey(conversationId),
    queryFn: async () => apiService.listQueuedChatMessages(requireConversationId(conversationId)),
    retry: false,
    staleTime: 10_000,
  });

export function useQueuedFollowUps(
  conversationId: string | undefined,
  options: { enabled?: boolean } = {},
) {
  const queryClient = useQueryClient();
  const isAuthenticated = useChatStore((state) => state.isAuthenticated);
  const isHosted = useChatStore((state) => state.computeSite === "hosted");
  const isAwaitingRemoteConversation = useChatStore((state) =>
    Boolean(conversationId && state.locallyCreatedConversationIds[conversationId]),
  );
  const canQueue =
    Boolean(conversationId) && isAuthenticated && isHosted && options.enabled !== false;
  const canList = canQueue && !isAwaitingRemoteConversation;
  const queryKey = queuedFollowUpsQueryKey(conversationId);
  const query = useQuery({ ...queuedFollowUpsQueryOptions(conversationId), enabled: canList });

  const queue = useMutation({
    mutationFn: (input: { content: string; request?: QueuedChatRequest }) =>
      apiService.queueChatMessage(requireConversationId(conversationId), {
        message: { role: "user", content: input.content },
        request: input.request ?? {},
      }),
    onSuccess: (queued) => {
      queryClient.setQueryData<QueuedChatMessage[]>(queryKey, (current = []) => [
        ...current.filter((item) => item.id !== queued.id),
        queued,
      ]);
    },
  });

  const remove = useMutation({
    mutationFn: (queuedId: string) =>
      apiService.removeQueuedChatMessage(requireConversationId(conversationId), queuedId),
    onMutate: (queuedId) => {
      queryClient.setQueryData<QueuedChatMessage[]>(queryKey, (current = []) =>
        current.filter((item) => item.id !== queuedId),
      );
    },
    meta: { invalidates: [queryKey], invalidateOn: "settled", awaitInvalidation: true },
  });

  return {
    canQueue,
    queued: query.data ?? [],
    queue,
    remove,
  };
}

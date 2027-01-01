import type { Message } from "@ngriffin_uk/polychat-library-chat/conversation-types";
import { ApiError, fetchSharedConversationHistory } from "@ngriffin_uk/polychat-library-client";
import { queryOptions, useQuery } from "@tanstack/react-query";

const NO_MESSAGES: Message[] = [];

const sharedConversationQueryOptions = (shareId: string | undefined) =>
  queryOptions({
    queryKey: ["shared-conversation", shareId],
    queryFn: () => fetchSharedConversationHistory(shareId ?? ""),
    enabled: Boolean(shareId),
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
  });

function describeSharedConversationError(shareId: string | undefined, error: Error | null) {
  if (!shareId) {
    return "Invalid share link";
  }

  if (!error) {
    return null;
  }

  if (!(error instanceof ApiError)) {
    return "An error occurred while loading the shared conversation.";
  }

  return error.status === 404
    ? "This shared conversation was not found or is no longer available."
    : "Failed to load the shared conversation.";
}

export function useSharedConversation(shareId: string | undefined) {
  const { data, error, isPending } = useQuery(sharedConversationQueryOptions(shareId));

  return {
    messages: data?.messages ?? NO_MESSAGES,
    isLoading: Boolean(shareId) && isPending,
    error: describeSharedConversationError(shareId, error),
  };
}

import { ConversationThreadsButton } from "@ngriffin_uk/polychat-component-conversation";
import { getConversationBranches, useChatStore } from "@ngriffin_uk/polychat-library-client";
import { useChat } from "@ngriffin_uk/polychat-library-react";
import { useQuery, queryOptions } from "@tanstack/react-query";
import { useState } from "react";
import { useShallow } from "zustand/react/shallow";

const conversationThreadsQueryOptions = (userId: number | undefined, conversationId: string) =>
  queryOptions({
    queryKey: ["conversation-threads", userId, conversationId],
    queryFn: () => getConversationBranches(conversationId),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

function BranchPicker({
  conversationId,
  userId,
  onSelect,
}: {
  conversationId: string;
  userId?: number;
  onSelect: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const query = useQuery({
    ...conversationThreadsQueryOptions(userId, conversationId),
    enabled: open,
  });

  return (
    <ConversationThreadsButton
      open={open}
      onOpenChange={setOpen}
      currentId={conversationId}
      data={query.data}
      isLoading={query.isFetching && !query.data}
      errorMessage={query.error?.message}
      onRetry={() => {
        void query.refetch();
      }}
      onSelect={(id) => {
        setOpen(false);
        onSelect(id);
      }}
    />
  );
}

export function ConversationThreadNavigation() {
  const { currentConversationId, isAuthenticated, user, setCurrentConversationId } = useChatStore(
    useShallow((state) => ({
      currentConversationId: state.currentConversationId,
      isAuthenticated: state.isAuthenticated,
      user: state.user,
      setCurrentConversationId: state.setCurrentConversationId,
    })),
  );
  const { data: conversation } = useChat(currentConversationId);

  if (
    !isAuthenticated ||
    !currentConversationId ||
    !conversation?.has_branches ||
    conversation.isLocalOnly
  ) {
    return null;
  }

  return (
    <BranchPicker
      key={`${user?.id}:${currentConversationId}`}
      conversationId={currentConversationId}
      userId={user?.id}
      onSelect={setCurrentConversationId}
    />
  );
}

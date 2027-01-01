import {
  listSavedItems,
  removeSavedItem,
  saveItem,
  useChatStore,
} from "@ngriffin_uk/polychat-library-client";
import type { SavedItem } from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, queryOptions } from "@tanstack/react-query";
import { useMemo } from "react";

export const SAVED_ITEMS_QUERY_KEY = "saved-items";

export const savedItemsQueryOptions = (conversationId: string | null | undefined) =>
  queryOptions({
    queryKey: [SAVED_ITEMS_QUERY_KEY, conversationId ?? null],
    queryFn: (): Promise<SavedItem[]> =>
      listSavedItems({ conversation_id: conversationId ?? undefined, limit: 100 }),
    staleTime: 1000 * 30,
  });

export function useSavedItems(conversationId: string | null | undefined) {
  const isAuthenticated = useChatStore((state) => state.isAuthenticated);
  const query = useQuery({
    ...savedItemsQueryOptions(conversationId),
    enabled: Boolean(conversationId) && isAuthenticated,
  });
  const items = query.data;
  const savedIds = useMemo(() => new Set((items ?? []).map((item) => item.id)), [items]);

  const toggle = useMutation({
    mutationFn: async (input: { conversationId: string; itemId: string; isSaved: boolean }) => {
      if (input.isSaved) {
        await saveItem({ conversation_id: input.conversationId, item_id: input.itemId });

        return;
      }

      await removeSavedItem(input.itemId);
    },
    meta: {
      errorToast: "Unable to change what you have kept",
      invalidates: [[SAVED_ITEMS_QUERY_KEY]],
      awaitInvalidation: true,
    },
  });

  return {
    items: items ?? [],
    savedIds,
    isLoading: query.isLoading,
    error: query.error,
    toggle: (conversationId: string, itemId: string, isSaved: boolean) => {
      toggle.mutate({ conversationId, itemId, isSaved });
    },
  };
}

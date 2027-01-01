import { apiService } from "@ngriffin_uk/polychat-library-client";
import type { MemoryDocument } from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";

import type { SaveMemoryDocumentRevisionInput } from "./useMemoryDocumentEditor.js";

export const teammateContextMemoryQueryPrefix = ["teammate-context-memory"] as const;
export const teammateContextMemoryQueryKey = (contextId: string) =>
  [...teammateContextMemoryQueryPrefix, contextId] as const;

export const teammateContextMemoryQueryOptions = (contextId: string) =>
  queryOptions({
    queryKey: teammateContextMemoryQueryKey(contextId),
    queryFn: () => apiService.getTeammateContextMemory(contextId),
  });

export function useTeammateContextMemory(contextId: string) {
  const queryClient = useQueryClient();
  const query = useQuery({
    ...teammateContextMemoryQueryOptions(contextId),
    enabled: Boolean(contextId),
  });
  const update = useMutation<MemoryDocument, Error, SaveMemoryDocumentRevisionInput>({
    mutationFn: (input) => apiService.updateTeammateContextMemory(contextId, input),
    onSuccess: (document) => {
      queryClient.setQueryData(teammateContextMemoryQueryKey(contextId), document);
    },
  });

  return { ...query, update };
}

import {
  dismissCorrection,
  listCorrections,
  useChatStore,
} from "@ngriffin_uk/polychat-library-client";
import { useMutation, useQuery, queryOptions } from "@tanstack/react-query";

export const CORRECTIONS_QUERY_KEY = ["memory-corrections"] as const;

export const correctionsQueryOptions = () =>
  queryOptions({ queryKey: CORRECTIONS_QUERY_KEY, queryFn: listCorrections, staleTime: 1000 * 30 });

export function useCorrections() {
  const isAuthenticated = useChatStore((state) => state.isAuthenticated);
  const query = useQuery({ ...correctionsQueryOptions(), enabled: isAuthenticated });
  const dismiss = useMutation({
    mutationFn: dismissCorrection,
    meta: {
      errorToast: "Could not forget that rule",
      invalidates: [CORRECTIONS_QUERY_KEY],
      awaitInvalidation: true,
    },
  });

  return {
    corrections: query.data ?? [],
    isLoading: query.isLoading,
    dismiss: (correctionId: string) => dismiss.mutate(correctionId),
    dismissingId: dismiss.isPending ? dismiss.variables : undefined,
  };
}

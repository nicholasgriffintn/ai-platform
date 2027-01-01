import {
  destroyBrowserSession,
  fetchBrowserSession,
  stopBrowserSession,
  submitBrowserApproval,
} from "@ngriffin_uk/polychat-library-client";
import type { SubmitBrowserApproval } from "@ngriffin_uk/polychat-schemas";
import { useQuery, useQueryClient, queryOptions } from "@tanstack/react-query";
import { useRef, useState } from "react";

export const browserSessionQueryOptions = (sessionId: string | undefined) =>
  queryOptions({
    queryKey: ["browser-session", sessionId],
    queryFn: () => fetchBrowserSession(sessionId ?? ""),
    retry: false,
    gcTime: 0,
  });

export function useBrowserSession(sessionId: string | undefined) {
  const queryClient = useQueryClient();
  const busy = useRef(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [closedSessionId, setClosedSessionId] = useState<string | null>(null);
  const closed = Boolean(sessionId) && closedSessionId === sessionId;
  const [actionError, setActionError] = useState<string | null>(null);
  const sessionQuery = browserSessionQueryOptions(sessionId);
  const query = useQuery({
    ...sessionQuery,
    enabled: Boolean(sessionId) && !closed,
    refetchInterval: (state) =>
      state.state.error ||
      ["completed", "failed", "cancelled"].includes(state.state.data?.status ?? "")
        ? false
        : 2000,
  });

  const run = async (action: () => Promise<void>, close = false) => {
    if (!sessionId || busy.current) {
      return;
    }

    busy.current = true;
    setIsSubmitting(true);
    setActionError(null);
    try {
      await action();
      if (close) {
        setClosedSessionId(sessionId);
        queryClient.removeQueries({ queryKey: sessionQuery.queryKey });
      } else {
        await query.refetch();
      }
    } catch {
      setActionError(
        "The browser update could not be confirmed. Refresh its state before trying again.",
      );
      await query.refetch();
    } finally {
      busy.current = false;
      setIsSubmitting(false);
    }
  };

  return {
    ...query,
    closed,
    isSubmitting,
    actionError,
    respond: (input: SubmitBrowserApproval) =>
      run(() => submitBrowserApproval(sessionId ?? "", input)),
    stop: () => run(() => stopBrowserSession(sessionId ?? "")),
    destroy: () => run(() => destroyBrowserSession(sessionId ?? ""), true),
  };
}

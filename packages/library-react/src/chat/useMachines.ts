import { apiService, useChatStore } from "@ngriffin_uk/polychat-library-client";
import { useQuery, queryOptions } from "@tanstack/react-query";

import { useLiveOrPoll } from "../sync/live-or-poll.js";

export const MACHINES_QUERY_KEY = "machines";

export const machinesQueryOptions = () =>
  queryOptions({
    queryKey: [MACHINES_QUERY_KEY],
    queryFn: apiService.fetchMachines,
    staleTime: 1000 * 60,
    gcTime: 1000 * 60 * 60,
    refetchOnWindowFocus: "always",
  });

export function useMachines(options: { enabled?: boolean } = {}) {
  const liveOrPoll = useLiveOrPoll();
  const isAuthenticated = useChatStore((state) => state.isAuthenticated);

  return useQuery({
    ...machinesQueryOptions(),
    enabled: (options.enabled ?? true) && isAuthenticated,
    refetchInterval: (query) => liveOrPoll(query, 1000 * 60, "machine.changed"),
  });
}

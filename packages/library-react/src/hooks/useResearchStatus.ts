import { apiService } from "@ngriffin_uk/polychat-library-client";
import type { ResearchStatus } from "@ngriffin_uk/polychat-schemas";
import { normalizeStatus } from "@ngriffin_uk/polychat-utility-core";
import { useQuery, queryOptions } from "@tanstack/react-query";

import { useLiveOrPoll } from "../sync/live-or-poll.js";

const FAILURE_STATUSES = new Set(["failed", "cancelled", "errored", "stopped"]);

interface UseResearchStatusOptions {
  runId?: string;
  provider?: string;
  enabled?: boolean;
  pollInterval?: number;
  initialData?: ResearchStatus;
}

const researchStatusQueryKey = (runId?: string, provider?: string) => [
  "research-status",
  runId ?? "",
  provider ?? "",
];

export const researchStatusQueryOptions = (runId?: string, provider?: string) =>
  queryOptions<ResearchStatus>({
    queryKey: researchStatusQueryKey(runId, provider),
    queryFn: async () => {
      if (!runId) {
        throw new Error("Research run ID is required");
      }

      return apiService.fetchResearchStatus(runId);
    },
    retry: 3,
    staleTime: 0,
  });

export function useResearchStatus({
  runId,
  provider,
  enabled = true,
  pollInterval = 10000,
  initialData,
}: UseResearchStatusOptions) {
  const liveOrPoll = useLiveOrPoll();
  const sanitizedInterval = Math.max(5000, pollInterval || 0);

  return useQuery({
    ...researchStatusQueryOptions(runId, provider),
    enabled: Boolean(runId) && enabled,
    initialData,
    refetchInterval: (query) =>
      liveOrPoll(
        query,
        (currentQuery) => {
          if (!enabled) {
            return false;
          }

          const data = currentQuery.state.data;
          const intervalFromData = data?.poll?.interval_ms;
          const effectiveInterval = Math.max(5000, (intervalFromData ?? sanitizedInterval) || 0);

          if (!data) {
            return effectiveInterval;
          }

          const status = normalizeStatus(data.run?.status);

          if (status === "completed") {
            return data.output ? false : effectiveInterval;
          }

          if (FAILURE_STATUSES.has(status)) {
            return false;
          }

          const pollCount = (query.state.dataUpdateCount || 0) + 1;

          if (pollCount > 10) {
            return Math.max(effectiveInterval, Math.min(60000, effectiveInterval * 1.5));
          }

          return effectiveInterval;
        },
        "job.changed",
      ),
  });
}

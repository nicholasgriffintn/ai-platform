import {
  listActivity,
  fetchSandboxRunControl,
  fetchSandboxRunEvents,
  fetchSandboxRunInstructions,
} from "@ngriffin_uk/polychat-library-client";
import {
  SANDBOX_RUNS_CAPABILITY_ID,
  sandboxRunDataSchema,
  type SandboxRunData,
} from "@ngriffin_uk/polychat-schemas";
import { useQuery, queryOptions } from "@tanstack/react-query";

import { useLiveOrPoll } from "../sync/live-or-poll.js";

const ACTIVE_REFRESH_MS = 2_000;
const IDLE_REFRESH_MS = 30_000;

export const projectWorkbenchRunsQueryKey = (projectId: string, conversationId?: string | null) =>
  ["project-workbench-runs", projectId, conversationId] as const;

function isActiveRun(run: SandboxRunData): boolean {
  return run.status === "queued" || run.status === "running" || run.status === "paused";
}

export const projectWorkbenchRunsQueryOptions = (
  projectId: string,
  conversationId?: string | null,
) =>
  queryOptions({
    queryKey: projectWorkbenchRunsQueryKey(projectId, conversationId),
    queryFn: async () => {
      const response = await listActivity({
        projectId,
        conversationId: conversationId ?? undefined,
        capabilityId: SANDBOX_RUNS_CAPABILITY_ID,
        limit: 100,
      });

      const runs = response.data.flatMap((activity) => {
        const parsed = sandboxRunDataSchema.safeParse(activity.data);

        return parsed.success ? [{ activity, run: parsed.data }] : [];
      });
      const current = runs[0];

      if (!current) {
        return { runs, control: undefined, instructions: [], detailError: undefined };
      }

      const [eventsResult, controlResult, instructionsResult] = await Promise.allSettled([
        fetchSandboxRunEvents(current.run.runId),
        fetchSandboxRunControl(current.run.runId),
        fetchSandboxRunInstructions(current.run.runId),
      ]);
      const eventEnvelopes = eventsResult.status === "fulfilled" ? eventsResult.value : [];
      const control = controlResult.status === "fulfilled" ? controlResult.value : undefined;
      const instructions =
        instructionsResult.status === "fulfilled" ? instructionsResult.value : [];
      const detailError = [eventsResult, controlResult, instructionsResult].find(
        (result) => result.status === "rejected",
      );
      const events = eventEnvelopes.map(({ event }) => event);

      return {
        runs: [
          {
            ...current,
            run: {
              ...current.run,
              events: events.length > 0 ? events : current.run.events,
            },
          },
          ...runs.slice(1),
        ],
        control,
        instructions,
        detailError: detailError?.status === "rejected" ? detailError.reason : undefined,
      };
    },
  });

export function useProjectWorkbenchRuns({
  projectId,
  conversationId,
  conversationIsStreaming,
}: {
  projectId: string;
  conversationId?: string | null;
  conversationIsStreaming: boolean;
}) {
  const liveOrPoll = useLiveOrPoll();
  const query = useQuery({
    ...projectWorkbenchRunsQueryOptions(projectId, conversationId),
    enabled: Boolean(projectId && conversationId),
    refetchInterval: (activeQuery) =>
      liveOrPoll(
        activeQuery,
        conversationIsStreaming || activeQuery.state.data?.runs.some(({ run }) => isActiveRun(run))
          ? ACTIVE_REFRESH_MS
          : IDLE_REFRESH_MS,
        "workbench_run.changed",
      ),
    refetchIntervalInBackground: true,
  });

  return {
    ...query,
    runs: query.data?.runs ?? [],
    currentRun: query.data?.runs[0]?.run,
    currentActivity: query.data?.runs[0]?.activity,
    currentControl: query.data?.control,
    currentInstructions: query.data?.instructions ?? [],
    detailError: query.data?.detailError,
  };
}

import { benchmarksService } from "@ngriffin_uk/polychat-library-client";
import { isActiveBenchmarkRunStatus } from "@ngriffin_uk/polychat-schemas";
import type {
  BenchmarkId,
  BenchmarkOfficialOverview,
  BenchmarkRun,
  BenchmarkVisibility,
  BenchmarkVoteRequest,
  QueueOfficialBenchmarkRunsRequest,
  RetryBenchmarkRunRequest,
  StartBenchmarkRunsRequest,
} from "@ngriffin_uk/polychat-schemas";
import { useMutation, useQuery, queryOptions } from "@tanstack/react-query";

export const BENCHMARKS_QUERY_KEY = "benchmarks";

const BOARD_STALE_TIME = 2 * 60 * 1000;
const ACTIVE_RUN_POLL_MS = 5000;

function hasActiveRun(runs: readonly BenchmarkRun[] | undefined): boolean {
  return Boolean(runs?.some((run) => isActiveBenchmarkRunStatus(run.status)));
}

function hasActiveOfficialRun(overview: BenchmarkOfficialOverview | undefined): boolean {
  return Boolean(
    overview?.boards.some((board) =>
      board.entrants.some(
        (entrant) => entrant.run && isActiveBenchmarkRunStatus(entrant.run.status),
      ),
    ),
  );
}

export const benchmarkIndexQueryOptions = () =>
  queryOptions({
    queryKey: [BENCHMARKS_QUERY_KEY, "index"],
    queryFn: () => benchmarksService.index(),
    staleTime: BOARD_STALE_TIME,
  });

export function useBenchmarkIndex() {
  return useQuery(benchmarkIndexQueryOptions());
}

export const benchmarkBoardQueryOptions = (benchmarkId: BenchmarkId) =>
  queryOptions({
    queryKey: [BENCHMARKS_QUERY_KEY, "board", benchmarkId],
    queryFn: () => benchmarksService.board(benchmarkId),
    staleTime: BOARD_STALE_TIME,
  });

export function useBenchmarkBoard(benchmarkId: BenchmarkId) {
  return useQuery(benchmarkBoardQueryOptions(benchmarkId));
}

export const benchmarkEntrantQueryOptions = (benchmarkId: BenchmarkId, modelId: string) =>
  queryOptions({
    queryKey: [BENCHMARKS_QUERY_KEY, "entrant", benchmarkId, modelId],
    queryFn: () => benchmarksService.entrant(benchmarkId, modelId),
    staleTime: BOARD_STALE_TIME,
  });

export function useBenchmarkEntrant(benchmarkId: BenchmarkId, modelId: string) {
  return useQuery(benchmarkEntrantQueryOptions(benchmarkId, modelId));
}

export const sharedBenchmarkRunQueryOptions = (token: string) =>
  queryOptions({
    queryKey: [BENCHMARKS_QUERY_KEY, "shared", token],
    queryFn: () => benchmarksService.shared(token),
  });

export function useSharedBenchmarkRun(token: string) {
  return useQuery(sharedBenchmarkRunQueryOptions(token));
}

export const myBenchmarkRunsQueryOptions = () =>
  queryOptions({
    queryKey: [BENCHMARKS_QUERY_KEY, "mine"],
    queryFn: () => benchmarksService.myRuns(),
  });

export function useMyBenchmarkRuns(enabled = true) {
  return useQuery({
    ...myBenchmarkRunsQueryOptions(),
    enabled,
    refetchInterval: (query) => (hasActiveRun(query.state.data) ? ACTIVE_RUN_POLL_MS : false),
  });
}

export const benchmarkRunQueryOptions = (runId: string | null) =>
  queryOptions({
    queryKey: [BENCHMARKS_QUERY_KEY, "run", runId],
    queryFn: () => benchmarksService.run(runId ?? ""),
  });

export function useBenchmarkRun(runId: string | null) {
  return useQuery({
    ...benchmarkRunQueryOptions(runId),
    enabled: Boolean(runId),
    refetchInterval: (query) => {
      const run = query.state.data?.run;

      return run && hasActiveRun([run]) ? ACTIVE_RUN_POLL_MS : false;
    },
  });
}

export function useBenchmarkEstimate() {
  return useMutation({
    mutationFn: (request: StartBenchmarkRunsRequest) => benchmarksService.estimate(request),
  });
}

export function useStartBenchmarkRuns() {
  return useMutation({
    mutationFn: (request: StartBenchmarkRunsRequest) => benchmarksService.start(request),
    meta: { invalidates: [[BENCHMARKS_QUERY_KEY, "mine"]], awaitInvalidation: true },
  });
}

export function useShareBenchmarkRun() {
  return useMutation({
    mutationFn: ({ runId, visibility }: { runId: string; visibility: BenchmarkVisibility }) =>
      benchmarksService.share(runId, visibility),
    meta: { invalidates: [[BENCHMARKS_QUERY_KEY]], awaitInvalidation: true },
  });
}

export function useDeleteBenchmarkRun() {
  return useMutation({
    mutationFn: (runId: string) => benchmarksService.remove(runId),
    meta: { invalidates: [[BENCHMARKS_QUERY_KEY, "mine"]], awaitInvalidation: true },
  });
}

export function useCancelBenchmarkRun() {
  return useMutation({
    mutationFn: (runId: string) => benchmarksService.cancel(runId),
    meta: { invalidates: [[BENCHMARKS_QUERY_KEY]], awaitInvalidation: true },
  });
}

export function useRetryBenchmarkRun() {
  return useMutation({
    mutationFn: ({ runId, ...request }: RetryBenchmarkRunRequest & { runId: string }) =>
      benchmarksService.retry(runId, request),
    meta: { invalidates: [[BENCHMARKS_QUERY_KEY]], awaitInvalidation: true },
  });
}

export const officialBenchmarkOverviewQueryOptions = () =>
  queryOptions({
    queryKey: [BENCHMARKS_QUERY_KEY, "official"],
    queryFn: () => benchmarksService.official(),
  });

export function useOfficialBenchmarkOverview(enabled = true) {
  return useQuery({
    ...officialBenchmarkOverviewQueryOptions(),
    enabled,
    refetchInterval: (query) =>
      hasActiveOfficialRun(query.state.data) ? ACTIVE_RUN_POLL_MS : false,
  });
}

export function useQueueOfficialBenchmarkRuns() {
  return useMutation({
    mutationFn: (request: QueueOfficialBenchmarkRunsRequest) =>
      benchmarksService.queueOfficial(request),
    meta: { invalidates: [[BENCHMARKS_QUERY_KEY]], awaitInvalidation: true },
  });
}

export const arenaPairQueryOptions = (benchmarkId: BenchmarkId) =>
  queryOptions({
    queryKey: [BENCHMARKS_QUERY_KEY, "arena", benchmarkId],
    queryFn: () => benchmarksService.arena(benchmarkId),
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  });

export function useArenaPair(benchmarkId: BenchmarkId, enabled: boolean) {
  return useQuery({ ...arenaPairQueryOptions(benchmarkId), enabled });
}

export function useArenaVote() {
  return useMutation({
    mutationFn: (request: BenchmarkVoteRequest) => benchmarksService.vote(request),
  });
}

import {
  benchmarkEstimateSchema,
  benchmarkPlayResultSchema,
  benchmarkPlayStartSchema,
  benchmarkRunsResponseSchema,
  type BenchmarkArenaPair,
  type BenchmarkBoard,
  type BenchmarkEstimate,
  type BenchmarkId,
  type BenchmarkIndex,
  type BenchmarkOfficialOverview,
  type BenchmarkPlayResult,
  type BenchmarkPlayStart,
  type BenchmarkPlaySubmitRequest,
  type BenchmarkQueueResult,
  type BenchmarkRun,
  type BenchmarkRunDetail,
  type BenchmarkVisibility,
  type BenchmarkVoteRequest,
  type BenchmarkVoteResult,
  type QueueOfficialBenchmarkRunsRequest,
  type RetryBenchmarkRunRequest,
  type StartBenchmarkRunsRequest,
} from "@ngriffin_uk/polychat-schemas";

import { apiMediaUrl } from "./media-url.js";
import { requestApi } from "./openapi-client.js";

export function benchmarkAssetUrl(path: string): string {
  return apiMediaUrl(path);
}

export const benchmarksService = {
  index(): Promise<BenchmarkIndex> {
    return requestApi("get", "/benchmarks");
  },
  board(benchmarkId: BenchmarkId): Promise<BenchmarkBoard> {
    return requestApi("get", "/benchmarks/{benchmark_id}", { path: { benchmark_id: benchmarkId } });
  },
  entrant(benchmarkId: BenchmarkId, modelId: string): Promise<BenchmarkRunDetail> {
    return requestApi("get", "/benchmarks/{benchmark_id}/models/{model_id}", {
      path: { benchmark_id: benchmarkId, model_id: modelId },
    });
  },
  shared(token: string): Promise<BenchmarkRunDetail> {
    return requestApi("get", "/benchmarks/runs/shared/{token}", { path: { token } });
  },
  async estimate(request: StartBenchmarkRunsRequest): Promise<BenchmarkEstimate> {
    return benchmarkEstimateSchema.parse(
      await requestApi("post", "/benchmarks/runs", { query: { dry_run: "true" }, body: request }),
    );
  },
  async start(request: StartBenchmarkRunsRequest): Promise<{ runs: BenchmarkRun[] }> {
    return benchmarkRunsResponseSchema.parse(
      await requestApi("post", "/benchmarks/runs", { body: request }),
    );
  },
  async myRuns(): Promise<BenchmarkRun[]> {
    return (await requestApi("get", "/benchmarks/runs")).data;
  },
  run(runId: string): Promise<BenchmarkRunDetail> {
    return requestApi("get", "/benchmarks/runs/{run_id}", { path: { run_id: runId } });
  },
  share(runId: string, visibility: BenchmarkVisibility): Promise<BenchmarkRun> {
    return requestApi("patch", "/benchmarks/runs/{run_id}", {
      path: { run_id: runId },
      body: { visibility },
    });
  },
  remove(runId: string): Promise<{ deleted: boolean }> {
    return requestApi("delete", "/benchmarks/runs/{run_id}", { path: { run_id: runId } });
  },
  cancel(runId: string): Promise<BenchmarkRun> {
    return requestApi("post", "/benchmarks/runs/{run_id}/cancel", { path: { run_id: runId } });
  },
  retry(runId: string, request: RetryBenchmarkRunRequest = {}): Promise<BenchmarkRun> {
    return requestApi("post", "/benchmarks/runs/{run_id}/retry", {
      path: { run_id: runId },
      body: request,
    });
  },
  official(): Promise<BenchmarkOfficialOverview> {
    return requestApi("get", "/benchmarks/runs/official");
  },
  queueOfficial(request: QueueOfficialBenchmarkRunsRequest): Promise<BenchmarkQueueResult> {
    return requestApi("post", "/benchmarks/runs/queue", { body: request });
  },
  arena(benchmarkId: BenchmarkId): Promise<{ pair: BenchmarkArenaPair | null }> {
    return requestApi("get", "/benchmarks/{benchmark_id}/arena", {
      path: { benchmark_id: benchmarkId },
    });
  },
  vote(request: BenchmarkVoteRequest): Promise<BenchmarkVoteResult> {
    return requestApi("post", "/benchmarks/votes", { body: request });
  },
  async play(benchmarkId: BenchmarkId): Promise<BenchmarkPlayStart> {
    return benchmarkPlayStartSchema.parse(
      await requestApi("post", "/benchmarks/{benchmark_id}/plays", {
        path: { benchmark_id: benchmarkId },
        body: {},
      }),
    );
  },
  async submitPlay(
    benchmarkId: BenchmarkId,
    request: BenchmarkPlaySubmitRequest,
  ): Promise<BenchmarkPlayResult> {
    return benchmarkPlayResultSchema.parse(
      await requestApi("post", "/benchmarks/{benchmark_id}/plays", {
        path: { benchmark_id: benchmarkId },
        body: request,
      }),
    );
  },
};

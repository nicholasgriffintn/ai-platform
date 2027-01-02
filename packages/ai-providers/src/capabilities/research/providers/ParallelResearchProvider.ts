import { fetchProviderJson } from "../../../fetch.js";
import { getAiGatewayMetadataHeaders, resolveAiGatewayCacheTtl } from "../../../gateway.js";
import { resolveTransport } from "../../../transport.js";
import type {
  ParallelResearchResult,
  ParallelTaskOutput,
  ParallelTaskRun,
  ResearchOptions,
} from "../../../types/index.js";
import { BaseResearchProvider, resolveResultTimeoutSeconds } from "../base.js";

const PARALLEL_API_BASE_URL = "https://api.parallel.ai";
const TASK_RUNS_PATH = "v1/tasks/runs";
const DEFAULT_PROCESSOR = "ultra";

export class ParallelResearchProvider extends BaseResearchProvider {
  protected readonly name = "parallel";
  protected readonly apiKeyName = "PARALLEL_API_KEY";

  private async request<T>(
    endpoint: string,
    options: { method?: "GET" | "POST"; body?: Record<string, unknown> },
  ): Promise<T> {
    const target = await resolveTransport({
      provider: this.name,
      endpoint,
      headers: {
        "x-api-key": await this.resolveApiKey(),
        "cf-aig-metadata": JSON.stringify({
          ...getAiGatewayMetadataHeaders({ user: this.user }),
          provider: this.name,
          feature: "research",
        }),
        "cf-aig-cache-ttl": resolveAiGatewayCacheTtl().toString(),
      },
      env: this.env,
      isOpenAiCompatible: false,
      directBaseUrl: PARALLEL_API_BASE_URL,
      userId: this.user?.id,
      keyStore: this.runtime.host.keyStore(this.env),
    });

    return fetchProviderJson<T>(this.name, target.url, { ...options, headers: target.headers });
  }

  private requestRun<T>(path: string): Promise<T> {
    return this.request(`${PARALLEL_API_BASE_URL}/${TASK_RUNS_PATH}/${path}`, { method: "GET" });
  }

  protected startRun(input: unknown, options?: ResearchOptions): Promise<ParallelTaskRun> {
    return this.request(TASK_RUNS_PATH, {
      body: {
        input,
        processor: options?.processor ?? DEFAULT_PROCESSOR,
        task_spec: options?.task_spec,
        enable_events: options?.enable_events,
        metadata: options?.metadata,
      },
    });
  }

  protected async fetchRun(
    runId: string,
    options?: ResearchOptions,
  ): Promise<ParallelResearchResult> {
    const id = encodeURIComponent(runId);
    const run = await this.requestRun<ParallelTaskRun>(id);

    if (run.status?.toLowerCase() !== "completed") {
      return { provider: this.name, run, warnings: run.warnings ?? null };
    }

    const result = await this.requestRun<{ run: ParallelTaskRun; output: ParallelTaskOutput }>(
      `${id}/result?timeout=${resolveResultTimeoutSeconds(options)}`,
    );

    return { provider: this.name, ...result, warnings: result.run?.warnings ?? null };
  }
}

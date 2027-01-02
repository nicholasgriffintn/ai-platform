import { sleep } from "@ngriffin_uk/polychat-utility-core";

import { resolveHostProviderApiKey } from "../../credentials.js";
import type { ProviderEnv, ProviderUser } from "../../env.js";
import type { ProviderRuntime } from "../../runtime.js";
import {
  getResearchRunId,
  type ExaResearchResult,
  type ParallelResearchResult,
  type ResearchOptions,
  type ResearchProvider,
  type ResearchProviderName,
  type ResearchResult,
  type ResearchResultError,
  type ResearchTaskHandle,
} from "../../types/index.js";
import { formatProviderError } from "../../utils/errors.js";

const FAILURE_STATUSES = new Set(["failed", "cancelled", "errored", "stopped"]);
const DEFAULT_POLL_INTERVAL_MS = 5_000;
const MIN_POLL_INTERVAL_MS = 500;
const DEFAULT_POLL_ATTEMPTS = 120;
const DEFAULT_RESULT_TIMEOUT_SECONDS = 5;
const MAX_RESULT_TIMEOUT_SECONDS = 60;

export function resolveResultTimeoutSeconds(options?: ResearchOptions): number {
  const requested = options?.polling?.timeout_seconds ?? DEFAULT_RESULT_TIMEOUT_SECONDS;

  return Math.max(1, Math.min(MAX_RESULT_TIMEOUT_SECONDS, requested));
}

export abstract class BaseResearchProvider implements ResearchProvider {
  protected abstract readonly name: ResearchProviderName;
  protected abstract readonly apiKeyName: string;
  private apiKey?: Promise<string>;

  constructor(
    protected readonly env: ProviderEnv,
    protected readonly user: ProviderUser | undefined,
    protected readonly runtime: ProviderRuntime,
  ) {}

  protected abstract startRun(
    input: unknown,
    options?: ResearchOptions,
  ): Promise<ResearchTaskHandle["run"]>;

  protected abstract fetchRun(
    runId: string,
    options?: ResearchOptions,
  ): Promise<ParallelResearchResult | ExaResearchResult>;

  protected resolveApiKey(): Promise<string> {
    this.apiKey ??= resolveHostProviderApiKey(this.runtime.host, {
      env: this.env,
      providerName: this.name,
      envKeyName: this.apiKeyName,
      userId: this.user?.id,
    });

    return this.apiKey;
  }

  async createResearchTask(
    input: unknown,
    options?: ResearchOptions,
  ): Promise<ResearchTaskHandle | ResearchResultError> {
    try {
      const run = await this.startRun(input, options);

      return getResearchRunId(run)
        ? { provider: this.name, run }
        : { status: "error", error: `The ${this.name} research task has no run ID` };
    } catch (error) {
      return {
        status: "error",
        error: await formatProviderError(error, `Could not start ${this.name} research`),
      };
    }
  }

  async fetchResearchResult(runId: string, options?: ResearchOptions): Promise<ResearchResult> {
    try {
      const result = await this.fetchRun(runId, options);
      const status = result.run.status?.toLowerCase();

      return FAILURE_STATUSES.has(status)
        ? {
            status: "error",
            error: result.run.error || `${this.name} research ${status} for run ${runId}`,
          }
        : result;
    } catch (error) {
      return {
        status: "error",
        error: await formatProviderError(error, `Could not fetch ${this.name} research`),
      };
    }
  }

  async performResearch(input: unknown, options?: ResearchOptions): Promise<ResearchResult> {
    const task = await this.createResearchTask(input, options);

    return "status" in task ? task : this.waitForResult(getResearchRunId(task.run), options);
  }

  private async waitForResult(runId: string, options?: ResearchOptions): Promise<ResearchResult> {
    const { interval_ms, max_attempts = DEFAULT_POLL_ATTEMPTS } = options?.polling ?? {};
    const interval =
      interval_ms && interval_ms >= MIN_POLL_INTERVAL_MS ? interval_ms : DEFAULT_POLL_INTERVAL_MS;
    const startedAt = Date.now();

    for (let attempt = 1; attempt <= max_attempts; attempt += 1) {
      const result = await this.fetchResearchResult(runId, options);

      if ("status" in result) {
        return result;
      }

      if (result.output || result.run.status === "completed") {
        return {
          ...result,
          poll: {
            attempts: attempt,
            interval_ms: interval,
            timeout_seconds: resolveResultTimeoutSeconds(options),
            elapsed_ms: Date.now() - startedAt,
          },
        };
      }

      if (attempt < max_attempts) {
        await sleep(interval);
      }
    }

    return {
      status: "error",
      error: `Timed out waiting for research result after ${max_attempts} attempts.`,
    };
  }
}

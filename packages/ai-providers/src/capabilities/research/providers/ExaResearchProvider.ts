import { fetchProviderJson } from "../../../fetch.js";
import type {
  ExaCitation,
  ExaResearchResult,
  ExaTaskOutput,
  ExaTaskRun,
  ResearchOptions,
} from "../../../types/index.js";
import { BaseResearchProvider } from "../base.js";

const EXA_RESEARCH_URL = "https://api.exa.ai/research/v1";
const DEFAULT_MODEL = "exa-research";

interface ExaResearch {
  researchId: string;
  status?: string;
  model?: string;
  createdAt?: string;
  completedAt?: string;
  output?: unknown;
  citations?: ExaCitation[];
  usage?: ExaTaskOutput["usage"];
  error?: string;
}

function toRun(research: ExaResearch): ExaTaskRun {
  return {
    research_id: research.researchId,
    status: research.status || "pending",
    model: research.model,
    created_at: research.createdAt,
    completed_at: research.completedAt,
    error: research.error,
  };
}

export class ExaResearchProvider extends BaseResearchProvider {
  protected readonly name = "exa";
  protected readonly apiKeyName = "EXA_API_KEY";

  private async request(
    path: string,
    options: { method?: "GET" | "POST"; body?: Record<string, unknown> },
  ): Promise<ExaResearch> {
    return fetchProviderJson<ExaResearch>(this.name, `${EXA_RESEARCH_URL}${path}`, {
      ...options,
      headers: { "x-api-key": await this.resolveApiKey() },
    });
  }

  protected async startRun(input: unknown, options?: ResearchOptions): Promise<ExaTaskRun> {
    return toRun(
      await this.request("", {
        body: {
          instructions: typeof input === "string" ? input : JSON.stringify(input),
          model: options?.model ?? DEFAULT_MODEL,
          outputSchema: options?.exa_spec?.output_schema,
        },
      }),
    );
  }

  protected async fetchRun(runId: string): Promise<ExaResearchResult> {
    const research = await this.request(`/${encodeURIComponent(runId)}`, { method: "GET" });
    const { output: content, citations, usage } = research;

    return {
      provider: this.name,
      run: toRun(research),
      output:
        research.status?.toLowerCase() === "completed" ? { content, citations, usage } : undefined,
      warnings: null,
    };
  }
}

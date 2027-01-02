import { getResearchRunId } from "@ngriffin_uk/polychat-ai-providers";
import { isRecord } from "@ngriffin_uk/polychat-utility-core";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";

import { getResearchProvider } from "~/infrastructure/providers/capabilities/research";
import { publishOutputJobChanged } from "~/modules/jobs/application/registry";
import { OutputRepository } from "~/modules/outputs/infrastructure/OutputRepository";
import type {
  IEnv,
  IUser,
  ResearchOptions,
  ResearchProviderName,
  ResearchResult,
  ResearchResultError,
} from "~/types";

export type ResearchOutcome = Exclude<ResearchResult, ResearchResultError>;

export interface ResearchRunReference {
  env: IEnv;
  user: IUser | undefined;
  runId: string;
  provider: ResearchProviderName;
  options?: ResearchOptions;
}

const OUTPUT_STATUSES: Record<string, "ready" | "failed"> = {
  completed: "ready",
  errored: "failed",
};

function failedOutcome(
  { provider, runId, options }: ResearchRunReference,
  error: string,
): ResearchOutcome {
  const now = new Date().toISOString();
  const run = { status: "errored", created_at: now, error, warnings: [error] };

  return provider === "exa"
    ? { provider, run: { ...run, research_id: runId }, warnings: [error] }
    : {
        provider,
        run: {
          ...run,
          run_id: runId,
          is_active: false,
          processor: options?.processor ?? "unknown",
          metadata: null,
          modified_at: now,
          taskgroup_id: null,
        },
        warnings: [error],
      };
}

async function saveOutcome(env: IEnv, userId: number, outcome: ResearchOutcome): Promise<void> {
  const outputs = new OutputRepository(env);
  const output = await outputs.getPersonalOutputByGroup(
    userId,
    getResearchRunId(outcome.run),
    "dynamic_app_response",
  );

  if (!output) {
    return;
  }

  const content = safeParseJson<Record<string, unknown>>(output.content) ?? {};
  const stored =
    isRecord(content.result) && isRecord(content.result.data) ? content.result.data : {};
  const { status } = outcome.run;

  if (
    isRecord(stored.run) &&
    stored.run.status === status &&
    (stored.output === undefined) === (outcome.output === undefined)
  ) {
    return;
  }

  publishOutputJobChanged(
    { env },
    userId,
    await outputs.updateOutput(output.id, {
      status: OUTPUT_STATUSES[status] ?? "pending",
      content: {
        ...content,
        result: {
          status: status === "errored" ? "error" : status,
          ...(outcome.run.error ? { error: outcome.run.error } : {}),
          data: { ...stored, ...outcome },
        },
        lastSyncedAt: new Date().toISOString(),
      },
      expectedRevision: output.revision,
      updatedByUserId: userId,
    }),
  );
}

export async function syncResearchOutcome(
  reference: ResearchRunReference,
): Promise<ResearchOutcome> {
  const { env, user, runId, provider, options } = reference;
  const result = await getResearchProvider(provider, { env, user }).fetchResearchResult(
    runId,
    options,
  );
  const outcome = "status" in result ? failedOutcome(reference, result.error) : result;

  if (user) {
    await saveOutcome(env, user.id, outcome);
  }

  return outcome;
}

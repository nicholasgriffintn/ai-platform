import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import { PENDING } from "@ngriffin_uk/polychat-ai-workflows";
import { isRecord } from "@ngriffin_uk/polychat-utility-core";
import { z } from "zod/v4";

import { definePoll } from "~/modules/queue/application/workflows";
import { syncResearchOutcome } from "~/modules/research/application/outcome";
import { UserRepository } from "~/modules/user/infrastructure/UserRepository";
import type { ResearchOptions } from "~/types";

const logger = getLogger({ prefix: "services/tasks/research-polling" });

const researchPollingPayload = z.object({
  runId: z.string().min(1),
  provider: z.enum(["parallel", "exa"]),
  userId: z.number(),
  options: z.custom<ResearchOptions>(isRecord).optional(),
  startedAt: z.string().optional(),
});

export const researchPolling = definePoll({
  payload: researchPollingPayload,
  check: async ({ runId, provider, userId, options }, { env }) => {
    const user = (await new UserRepository(env).getUserById(userId)) ?? undefined;
    const { run, output } = await syncResearchOutcome({ env, user, runId, provider, options });

    logger.info("Research task checked", { run_id: runId, status: run.status });

    if (run.status === "completed") {
      return { status: "success", message: "Research task completed", data: { runId, output } };
    }

    if (run.status === "errored") {
      return {
        status: "success",
        message: "Research task failed",
        data: { runId, error: run.error },
      };
    }

    return PENDING;
  },
});

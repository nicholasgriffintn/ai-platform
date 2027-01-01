import { INFRA_RECONCILIATION_TASK_TYPE } from "@ngriffin_uk/polychat-schemas";

import { defineSchedule, type AppWorkflows } from "~/modules/queue/application/workflows";

import { checkD1WriteBreaker } from "../write-breaker";
import { InfraReconciliationHandler } from "./InfraReconciliationHandler";
import { scheduleInfraReconciliation } from "./schedule";

export function registerInfraQueue(workflows: AppWorkflows): void {
  workflows.register(INFRA_RECONCILIATION_TASK_TYPE, new InfraReconciliationHandler());

  workflows.every(
    "0 4 * * *",
    defineSchedule({
      name: "infra-reconciliation",
      run: ({ env }) => scheduleInfraReconciliation(env),
    }),
  );

  workflows.every(
    "*/15 * * * *",
    defineSchedule({
      name: "d1-write-breaker",
      run: async ({ env }) => {
        await checkD1WriteBreaker(env);
      },
    }),
  );
}

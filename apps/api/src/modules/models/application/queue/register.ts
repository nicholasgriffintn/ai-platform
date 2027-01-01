import { refreshModelCatalogue } from "~/modules/models/infrastructure/catalogue-store";
import { defineSchedule, type AppWorkflows } from "~/modules/queue/application/workflows";

export function registerModelsQueue(workflows: AppWorkflows): void {
  workflows.every(
    "*/15 * * * *",
    defineSchedule({
      name: "model-catalogue-refresh",
      run: ({ env }) => refreshModelCatalogue(env),
    }),
  );
}

import { authorise } from "@ngriffin_uk/polychat-library-policy";
import type { HostManifest } from "@ngriffin_uk/polychat-schemas";

import type { Repositories } from "~/infrastructure/database/repositories";
import { ModelSpendRepository } from "~/modules/model-governance/infrastructure/ModelSpendRepository";
import { conflict } from "~/modules/model-registry/application/access";

export async function requireHostingBudgetCompatibility(
  repositories: Repositories,
  workspaceId: string,
  projectId: string | null,
  host: Pick<HostManifest, "name" | "pauseSupported">,
): Promise<void> {
  if (host.pauseSupported !== false) {
    return;
  }

  const budgets = await repositories.get(ModelSpendRepository).listBudgets(workspaceId);

  const requiresPause = budgets.some(
    (budget) =>
      (budget.project_id === null || budget.project_id === projectId) &&
      (budget.hard_stop || budget.idle_pause_minutes !== null),
  );

  const isAuthorised = authorise("model.host", {
    pauseSupported: host.pauseSupported !== false,
    requiresPause,
  }).allowed;

  if (!isAuthorised) {
    throw conflict(
      `${host.name} cannot pause, so it cannot enforce this scope's budget hard stop or idle pause. Choose a host that supports pausing or revise the budget settings.`,
    );
  }
}

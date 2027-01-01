import type { MachineRunSnapshot } from "@ngriffin_uk/polychat-schemas";
import { abortableDelay } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import { ConversationRunRepository } from "~/modules/conversations/infrastructure/ConversationRunRepository";

import { callMachineRuns, requireMachineRun } from "./runs";

const MACHINE_RUN_POLL_INTERVAL_MS = 1000;

export async function pollMachineRun(
  context: ServiceContext,
  machineId: string,
  machineRunId: string,
  created: MachineRunSnapshot,
  deadline: number | undefined,
  onText: (text: string) => void,
): Promise<string> {
  const cancelRun = () =>
    callMachineRuns(context, machineId, (runs) => runs.cancelRun(machineRunId)).catch(
      () => undefined,
    );
  let snapshot = created;

  onText(snapshot.text);

  while (snapshot.state === "pending" || snapshot.state === "running") {
    if (deadline !== undefined && Date.now() >= deadline) {
      await cancelRun();
      throw new AssistantError(
        "Machine execution exceeded its deadline",
        ErrorType.PROVIDER_ERROR,
        504,
      );
    }

    const runId = context.executionRunId;
    const run = runId
      ? await context.repositories.get(ConversationRunRepository).getById(runId)
      : null;

    if (run?.cancellationRequestedAt || run?.status === "cancelled") {
      await cancelRun();
      throw new AssistantError("Machine execution was cancelled", ErrorType.CONFLICT_ERROR, 409);
    }

    await abortableDelay(MACHINE_RUN_POLL_INTERVAL_MS);
    snapshot = requireMachineRun(
      await callMachineRuns(context, machineId, (runs) => runs.readRun(machineRunId)),
    );
    onText(snapshot.text);
  }

  if (snapshot.state !== "completed") {
    throw new AssistantError(
      snapshot.error ?? "Machine execution did not complete",
      ErrorType.PROVIDER_ERROR,
    );
  }

  return snapshot.text;
}

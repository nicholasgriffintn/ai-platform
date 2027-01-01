import {
  isMachineOnline,
  type MachineRunRequest,
  type MachineRunSnapshot,
  type MachineRuntime,
} from "@ngriffin_uk/polychat-schemas";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import { callDurableObject, getDurableObjectStub } from "~/infrastructure/durable-objects/client";
import {
  MachineRepository,
  type StoredMachine,
} from "~/modules/machines/infrastructure/MachineRepository";
import type {
  MachineRunCoordinatorRpc,
  MachineRunResult,
} from "~/modules/machines/infrastructure/run-coordinator";
import { publishMachineEvent } from "~/modules/sync/application/conversation-events";
import { getRequestUserSettings } from "~/modules/user/application/request-settings";

interface MachineRunAccess {
  ownerOnly?: boolean;
}

async function requireMachine(
  context: ServiceContext,
  machineId: string,
  { ownerOnly = false }: MachineRunAccess = {},
): Promise<StoredMachine> {
  const user = context.requireUser();
  const settings = await getRequestUserSettings(context);
  const machine = await context.repositories
    .get(MachineRepository)
    .findAccessible(user.id, machineId);
  const owned = machine?.userId === user.id;

  if (!machine || (owned ? settings?.advertise_machines === false : ownerOnly)) {
    throw new AssistantError("Machine unavailable", ErrorType.NOT_FOUND);
  }

  return machine;
}

function callCoordinator<T>(
  context: ServiceContext,
  machine: StoredMachine,
  call: (runs: MachineRunCoordinatorRpc) => Promise<T>,
): Promise<T> {
  const stub = getDurableObjectStub(
    context.env.MACHINE_RUN_COORDINATOR,
    `${machine.userId}:${machine.machineId}`,
  );

  if (!stub) {
    throw new AssistantError(
      "Machine execution is not configured on this server.",
      ErrorType.CONFIGURATION_ERROR,
    );
  }

  return callDurableObject(() => call(stub));
}

export async function callMachineRuns<T>(
  context: ServiceContext,
  machineId: string,
  call: (runs: MachineRunCoordinatorRpc) => Promise<T>,
  access?: MachineRunAccess,
): Promise<T> {
  return callCoordinator(context, await requireMachine(context, machineId, access), call);
}

export function requireMachineRun<T>(result: MachineRunResult<T>): T {
  if (result.ok === false) {
    throw new AssistantError(result.error, ErrorType.PROVIDER_ERROR, result.status);
  }

  return result.value;
}

function canRun(machine: StoredMachine, runtime: MachineRuntime, request: MachineRunRequest) {
  if (!("kind" in request)) {
    return (
      runtime.kind === "model" &&
      runtime.vendor === request.vendor &&
      runtime.readiness.status === "ready" &&
      runtime.models.some((model) => model.nativeId === request.nativeModelId) &&
      machine.capabilities.includes("model-relay")
    );
  }

  if (request.kind === "tool") {
    return (
      runtime.kind === "local-tools" &&
      runtime.directories.some((directory) => directory.id === request.directoryId) &&
      machine.capabilities.includes("local-tools")
    );
  }

  return (
    runtime.kind === "agent" &&
    runtime.vendor === request.driver &&
    runtime.readiness.state === "ready" &&
    machine.capabilities.includes("agent-run")
  );
}

export async function createMachineRun(
  context: ServiceContext,
  machineId: string,
  request: MachineRunRequest,
): Promise<MachineRunSnapshot> {
  const user = context.requireUser();
  const machine = await requireMachine(context, machineId);

  if (!isMachineOnline(machine)) {
    throw new AssistantError(
      `Waiting for ${machine.userId === user.id ? (user.name ?? "you") : "its owner"} to bring ${machine.label} back online. Open Polychat on that machine to carry on.`,
      ErrorType.PARAMS_ERROR,
    );
  }

  if (!machine.runtimes.some((runtime) => canRun(machine, runtime, request))) {
    throw new AssistantError(
      "kind" in request && request.kind === "tool"
        ? "That folder is not available on this machine right now."
        : "The model is not available on this machine.",
      ErrorType.PARAMS_ERROR,
    );
  }

  const snapshot = requireMachineRun(
    await callCoordinator(context, machine, (runs) => runs.createRun(request)),
  );

  publishMachineEvent(context, machine.userId, machineId, { queued: true });

  return snapshot;
}

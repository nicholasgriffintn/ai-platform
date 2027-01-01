import type {
  SandboxPreviewSessionRecord,
  SandboxRunControl,
  SandboxRunDispatchMessage,
  SandboxRunEvent,
} from "@ngriffin_uk/polychat-schemas";
import type { StartFiberResult } from "agents";

import { callDurableObject, getDurableObjectStub } from "~/infrastructure/durable-objects/client";
import type { IEnv } from "~/types";

import type { InstructionRequest, InstructionResult } from "./instructions";
import type { RunControlUpdate, SandboxRunCoordinatorRpc } from "./object";
import type { PreviewSessionResult } from "./preview-sessions";
import type { CoordinatorEventEnvelope, CoordinatorInstructionEnvelope } from "./types";

interface RunReference {
  env: IEnv | undefined;
  runId: string;
}

async function callCoordinator<T, TFallback>(
  { env, runId }: RunReference,
  fallback: TFallback,
  call: (coordinator: SandboxRunCoordinatorRpc) => Promise<T>,
): Promise<T | TFallback> {
  const stub = getDurableObjectStub(env?.SANDBOX_RUN_COORDINATOR, runId);

  return stub ? callDurableObject(() => call(stub)) : fallback;
}

async function requireCoordinator<T>(
  { env, runId }: RunReference,
  call: (coordinator: SandboxRunCoordinatorRpc) => Promise<T>,
): Promise<T> {
  const stub = getDurableObjectStub(env?.SANDBOX_RUN_COORDINATOR, runId);

  if (!stub) {
    throw new Error("SANDBOX_RUN_COORDINATOR binding is not configured");
  }

  return callDurableObject(() => call(stub));
}

export async function initRunCoordinatorControl(
  env: IEnv | undefined,
  control: SandboxRunControl,
): Promise<void> {
  await callCoordinator({ env, runId: control.runId }, undefined, (coordinator) =>
    coordinator.initControl(control),
  );
}

export function startRunCoordinatorDispatchFiber(
  params: RunReference & { message: SandboxRunDispatchMessage },
): Promise<StartFiberResult | null> {
  return callCoordinator(params, null, (coordinator) => coordinator.startDispatch(params.message));
}

export function updateRunCoordinatorControl({
  env,
  runId,
  ...update
}: RunReference & RunControlUpdate): Promise<SandboxRunControl | null> {
  return callCoordinator({ env, runId }, null, (coordinator) => coordinator.updateControl(update));
}

export function getRunCoordinatorControl(
  env: IEnv | undefined,
  runId: string,
): Promise<SandboxRunControl | null> {
  return callCoordinator({ env, runId }, null, (coordinator) => coordinator.readControl());
}

export async function appendRunCoordinatorEvent(
  params: RunReference & { event: SandboxRunEvent },
): Promise<void> {
  await callCoordinator(params, undefined, (coordinator) => coordinator.recordEvent(params.event));
}

export function listRunCoordinatorEvents(
  params: RunReference & { after?: number },
): Promise<CoordinatorEventEnvelope[]> {
  return callCoordinator(params, [], (coordinator) => coordinator.listEvents(params.after ?? 0));
}

export async function openRunCoordinatorEventsSocket({
  env,
  runId,
}: RunReference): Promise<WebSocket | null> {
  const stub = getDurableObjectStub(env?.SANDBOX_RUN_COORDINATOR, runId);

  if (!stub) {
    return null;
  }

  const { webSocket } = await callDurableObject(() =>
    stub.fetch("https://sandbox-run-coordinator/events", { headers: { Upgrade: "websocket" } }),
  );

  webSocket?.accept();

  return webSocket;
}

export function submitRunCoordinatorInstruction({
  env,
  runId,
  ...request
}: RunReference & InstructionRequest): Promise<InstructionResult | null> {
  return callCoordinator({ env, runId }, null, (coordinator) =>
    coordinator.submitInstruction(request),
  );
}

export function listRunCoordinatorInstructions(
  params: RunReference & { after?: number },
): Promise<CoordinatorInstructionEnvelope[]> {
  return callCoordinator(params, [], (coordinator) =>
    coordinator.listInstructions(params.after ?? 0),
  );
}

export function createRunCoordinatorPreviewSession(
  params: RunReference & { session: SandboxPreviewSessionRecord },
): Promise<PreviewSessionResult> {
  return requireCoordinator(params, (coordinator) => coordinator.createPreview(params.session));
}

export function getRunCoordinatorPreviewSession(
  params: RunReference & { previewId: string },
): Promise<SandboxPreviewSessionRecord | null> {
  return requireCoordinator(params, (coordinator) => coordinator.readPreview(params.previewId));
}

export function consumeRunCoordinatorPreviewSession(
  params: RunReference & { bootstrapJti: string; previewId: string },
): Promise<PreviewSessionResult> {
  return requireCoordinator(params, (coordinator) =>
    coordinator.consumePreview(params.previewId, params.bootstrapJti),
  );
}

export function revokeRunCoordinatorPreviewSession(
  params: RunReference & { previewId: string },
): Promise<void> {
  return requireCoordinator(params, (coordinator) => coordinator.revokePreview(params.previewId));
}

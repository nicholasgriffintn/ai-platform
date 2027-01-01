import {
  sandboxRunControlSchema,
  sandboxRunInstructionSchema,
  type ConnectSandboxInstallationInput,
  type CreateSandboxPreviewRequest,
  type CreateSandboxConnectionInput,
  type SandboxConnection,
  type SandboxConnectionRepositoriesPayload,
  type SandboxInstallConfig,
  type SandboxPreviewAccess,
  type SandboxRunControl,
  type SandboxRunEventEnvelope,
  type SandboxRunInstruction,
  type SandboxRunInstructionEnvelope,
  type SandboxRunInstructionKind,
  type SandboxServiceAction,
  type UpdateSandboxRunControl,
} from "@ngriffin_uk/polychat-schemas";

import { actOnEnvironment } from "./environments.js";
import { listApiItems, requestApi } from "./openapi-client.js";

export async function fetchSandboxConnections(): Promise<{
  connections: SandboxConnection[];
  installConfig: SandboxInstallConfig;
}> {
  const page = await requestApi("get", "/connections/github");

  return { connections: page.data, installConfig: page.install_config };
}

export async function upsertSandboxConnection(input: CreateSandboxConnectionInput): Promise<void> {
  await requestApi("post", "/connections/github", { body: input });
}

export async function connectSandboxInstallation(
  input: ConnectSandboxInstallationInput,
): Promise<void> {
  await requestApi("post", "/connections/github", { body: input });
}

export async function fetchSandboxConnectionRepositories(
  installationId: number,
): Promise<string[]> {
  const data = await requestApi("get", "/connections/github/{installation_id}/repositories", {
    path: { installation_id: installationId },
  });

  return data.repositories ?? [];
}

export async function updateSandboxConnectionRepositories(
  installationId: number,
  input: SandboxConnectionRepositoriesPayload,
): Promise<void> {
  await requestApi("patch", "/connections/github/{installation_id}/repositories", {
    path: { installation_id: installationId },
    body: input,
  });
}

export async function deleteSandboxConnection(installationId: number): Promise<void> {
  await requestApi("delete", "/connections/github/{installation_id}", {
    path: { installation_id: installationId },
  });
}

export async function submitSandboxRunInstruction(params: {
  runId: string;
  kind?: SandboxRunInstructionKind;
  idempotencyKey: string;
  content?: string;
  command?: string;
  requestId?: string;
  approvalStatus?: "approved" | "rejected";
  serviceName?: string;
  serviceAction?: SandboxServiceAction;
  timeoutSeconds?: number;
  escalateAfterSeconds?: number;
}): Promise<SandboxRunInstruction> {
  return sandboxRunInstructionSchema.parse(
    await requestApi("post", "/environments/{environment_id}/instructions", {
      path: { environment_id: params.runId },
      body: {
        kind: params.kind ?? "message",
        idempotencyKey: params.idempotencyKey,
        content: params.content,
        command: params.command,
        requestId: params.requestId,
        approvalStatus: params.approvalStatus,
        serviceName: params.serviceName,
        serviceAction: params.serviceAction,
        timeoutSeconds: params.timeoutSeconds,
        escalateAfterSeconds: params.escalateAfterSeconds,
      },
    }),
  );
}

export async function fetchSandboxRunEvents(runId: string): Promise<SandboxRunEventEnvelope[]> {
  return listApiItems("/environments/{environment_id}/events", { path: { environment_id: runId } });
}

export async function fetchSandboxRunInstructions(
  runId: string,
): Promise<SandboxRunInstructionEnvelope[]> {
  return listApiItems("/environments/{environment_id}/instructions", {
    path: { environment_id: runId },
  });
}

export async function fetchSandboxRunControl(runId: string): Promise<SandboxRunControl> {
  return requestApi("get", "/environments/{environment_id}/control", {
    path: { environment_id: runId },
  });
}

export async function updateSandboxRunControl(
  runId: string,
  input: UpdateSandboxRunControl,
): Promise<SandboxRunControl> {
  const { action, reason, extensionSeconds, expectedUpdatedAt } = input;

  return sandboxRunControlSchema.parse(
    await actOnEnvironment(
      runId,
      action === "extend_inspection"
        ? { action, extension_seconds: extensionSeconds, expected_updated_at: expectedUpdatedAt }
        : { action, reason, expected_updated_at: expectedUpdatedAt },
      "sandbox",
    ),
  );
}

export async function createSandboxPreview(
  runId: string,
  input: CreateSandboxPreviewRequest,
): Promise<SandboxPreviewAccess> {
  return requestApi("post", "/environments/{environment_id}/previews", {
    path: { environment_id: runId },
    body: input,
  });
}

export async function fetchSandboxPreview(
  runId: string,
  previewId: string,
): Promise<SandboxPreviewAccess> {
  return requestApi("get", "/environments/{environment_id}/previews/{preview_id}", {
    path: { environment_id: runId, preview_id: previewId },
  });
}

export async function revokeSandboxPreview(runId: string, previewId: string): Promise<void> {
  await requestApi("delete", "/environments/{environment_id}/previews/{preview_id}", {
    path: { environment_id: runId, preview_id: previewId },
  });
}

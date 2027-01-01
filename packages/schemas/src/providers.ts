import z from "zod/v4";

import type { AgentRuntimeVendor } from "./desktop-runtimes.js";

export type AgentDriver = AgentRuntimeVendor | "polychat-sandbox";

export const providerCapabilitiesSchema = z
  .object({
    picksOwnModel: z.boolean(),
    writesFiles: z.boolean(),
    runsCommands: z.boolean(),
    reportsApprovals: z.boolean(),
    resumesSessions: z.boolean(),
    runsUnattended: z.boolean(),
  })
  .strict();

export const agentWorkspaceRequirementSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("directory") }).strict(),
  z.object({ kind: z.literal("repository") }).strict(),
  z.object({ kind: z.literal("none") }).strict(),
]);

export const permissionModeSchema = z.enum([
  "supervised",
  "auto_accept_edits",
  "auto",
  "full_access",
]);
export const DEFAULT_PERMISSION_MODE = "auto_accept_edits" as const;

export const agentDirectorySchema = z
  .object({
    id: z.string().min(1),
    path: z.string().min(1),
    label: z.string().min(1).max(120),
    approvedAt: z.string(),
    lastUsedAt: z.string().nullable(),
    isGitRepo: z.boolean(),
  })
  .strict();

export type ProviderCapabilities = z.infer<typeof providerCapabilitiesSchema>;
export type AgentWorkspaceRequirement = z.infer<typeof agentWorkspaceRequirementSchema>;
export type PermissionMode = z.infer<typeof permissionModeSchema>;
export type AgentDirectory = z.infer<typeof agentDirectorySchema>;

export function resolveEffectivePermissionMode(
  requested: PermissionMode | undefined,
  stored: unknown,
  supportedModes?: readonly PermissionMode[],
): PermissionMode {
  const fallback = supportedModes?.[0];
  const isSupported = (mode: PermissionMode) => !supportedModes || supportedModes.includes(mode);

  if (requested && isSupported(requested)) {
    return requested;
  }

  const parsed = permissionModeSchema.safeParse(stored);
  const resolved = parsed.success ? parsed.data : DEFAULT_PERMISSION_MODE;

  return isSupported(resolved) ? resolved : (fallback ?? resolved);
}

const PERMISSION_MODE_LABELS: Record<PermissionMode, string> = {
  supervised: "Supervised",
  auto_accept_edits: "Auto-accept edits",
  auto: "Auto",
  full_access: "Full access",
};

export function getPermissionModeLabel(mode: PermissionMode): string {
  return PERMISSION_MODE_LABELS[mode];
}

const APPROVAL_DEPENDENT_MODES: ReadonlySet<PermissionMode> = new Set<PermissionMode>([
  "supervised",
]);

export function getPermissionModeUnavailableReason(
  capabilities: Pick<ProviderCapabilities, "reportsApprovals"> | undefined,
  mode: PermissionMode,
  supportedModes: readonly PermissionMode[] = [
    "supervised",
    "auto_accept_edits",
    "auto",
    "full_access",
  ],
): string | undefined {
  if (!capabilities) {
    return undefined;
  }

  if (mode === "auto" && !supportedModes.includes(mode)) {
    return "Auto is unavailable because this provider does not report its own review.";
  }

  if (APPROVAL_DEPENDENT_MODES.has(mode) && !capabilities.reportsApprovals) {
    return `${getPermissionModeLabel(mode)} is unavailable because this provider cannot answer approval requests. Choose a mode that runs without them.`;
  }

  if (!supportedModes.includes(mode)) {
    return "This provider does not support that permission mode.";
  }

  return undefined;
}

const LOCAL_AGENT_CAPABILITIES: ProviderCapabilities = {
  picksOwnModel: true,
  writesFiles: true,
  runsCommands: true,
  reportsApprovals: true,
  resumesSessions: true,
  runsUnattended: true,
};

export function getAgentCapabilities(driver: AgentDriver): ProviderCapabilities {
  return { ...LOCAL_AGENT_CAPABILITIES, picksOwnModel: driver !== "polychat-sandbox" };
}

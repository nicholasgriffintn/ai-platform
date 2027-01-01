import {
  AGENT_HARNESS_DEFINITIONS,
  AGENT_HARNESS_PROVIDER,
  type AgentHarnessDefinition,
  type AgentHarnessId,
} from "./agent-harness.js";
import { agentModelId } from "./agent-model-id.js";
import { AGENT_RUNTIME_VENDORS, type AgentRuntimeVendor } from "./desktop-runtimes.js";
import type { ModelConfig, ModelConfigItem } from "./models.js";
import {
  getAgentCapabilities,
  type AgentDriver,
  type AgentWorkspaceRequirement,
  type PermissionMode,
  type ProviderCapabilities,
} from "./providers.js";

type AgentCatalogueEntry = Pick<ModelConfigItem, "runsOn" | "isFree"> & {
  driver: AgentDriver;
  name: string;
  description: string;
  workspace: AgentWorkspaceRequirement;
  permissionModes: PermissionMode[];
};

const LOCAL_AGENTS: Record<
  AgentRuntimeVendor,
  { name: string; maker: string; reviewsItself?: boolean }
> = {
  "claude-code": { name: "Claude Code", maker: "Anthropic", reviewsItself: true },
  codex: { name: "Codex", maker: "OpenAI", reviewsItself: true },
  copilot: { name: "GitHub Copilot", maker: "GitHub", reviewsItself: true },
  cursor: { name: "Cursor", maker: "Cursor" },
  gemini: { name: "Gemini CLI", maker: "Google" },
  grok: { name: "Grok", maker: "xAI" },
  "mistral-vibe": { name: "Mistral Vibe", maker: "Mistral" },
  opencode: { name: "OpenCode", maker: "OpenCode" },
};

const AGENT_CATALOGUE: AgentCatalogueEntry[] = [
  ...AGENT_RUNTIME_VENDORS.map((driver): AgentCatalogueEntry => {
    const { name, maker, reviewsItself } = LOCAL_AGENTS[driver];

    return {
      driver,
      name,
      description: `${maker}'s coding agent for your workspace.`,
      workspace: { kind: "directory" },
      runsOn: "device",
      isFree: true,
      permissionModes: [
        "supervised",
        "auto_accept_edits",
        ...(reviewsItself ? (["auto"] as const) : []),
        "full_access",
      ],
    };
  }),
  {
    driver: "polychat-sandbox",
    name: "Polychat Sandbox",
    description: "A disposable coding agent for a repository workspace.",
    workspace: { kind: "repository" },
    runsOn: "server",
    isFree: false,
    permissionModes: ["supervised", "auto_accept_edits", "full_access"],
  },
];

export function agentHarnessModelId(harness: AgentHarnessId): string {
  return agentModelId(`harness-${harness}`);
}

function harnessCapabilities(definition: AgentHarnessDefinition): ProviderCapabilities {
  const actsOnFiles =
    definition.capabilities.workspaceTools || definition.capabilities.ownsEnvironment;

  return {
    picksOwnModel: definition.runtime === "remote",
    writesFiles: actsOnFiles,
    runsCommands: actsOnFiles,
    reportsApprovals: definition.capabilities.approvals,
    resumesSessions: true,
    runsUnattended: true,
  };
}

function harnessModelConfig(definition: AgentHarnessDefinition): ModelConfigItem {
  return {
    kind: "agent",
    matchingModel: definition.id,
    name: definition.name,
    description: definition.description,
    provider: AGENT_HARNESS_PROVIDER,
    modalities: { input: ["text"], output: ["text"] },
    runsOn: "server",
    isFree: false,
    agent: {
      capabilities: harnessCapabilities(definition),
      workspace: { kind: "none" },
      permissionModes: definition.permissionModes,
    },
  };
}

export const agentModelConfig: ModelConfig = {
  ...Object.fromEntries(
    AGENT_CATALOGUE.map(
      ({ driver, name, description, workspace, runsOn, isFree, permissionModes }) => [
        agentModelId(driver),
        {
          kind: "agent",
          matchingModel: driver,
          name,
          description,
          provider: driver,
          modalities: { input: ["text"], output: ["text"] },
          runsOn,
          isFree,
          agent: {
            capabilities: getAgentCapabilities(driver),
            workspace,
            permissionModes,
          },
        } satisfies ModelConfigItem,
      ],
    ),
  ),
  ...Object.fromEntries(
    Object.values(AGENT_HARNESS_DEFINITIONS).map((definition) => [
      agentHarnessModelId(definition.id),
      harnessModelConfig(definition),
    ]),
  ),
};

import type { AgentRuntimeVendor, PermissionMode } from "@ngriffin_uk/polychat-schemas";

export interface AgentIsolation {
  homePath: string;
  sandboxed: boolean;
}

interface AgentProfile {
  nativeModes: Partial<Record<PermissionMode, string>> | null;
  modeCategory?: string;
  answersEdits?: boolean;
  isolationMeta?: (isolation: AgentIsolation) => Record<string, unknown>;
}

function claudeIsolationMeta({ homePath, sandboxed }: AgentIsolation): Record<string, unknown> {
  return {
    claudeCode: {
      options: {
        settingSources: ["project", "local"],
        strictMcpConfig: true,
        allowedTools: ["mcp__polychat"],
        settings: {
          claudeMdExcludes: [`${homePath}/.claude/**`],
          ...(sandboxed ? { sandbox: { enabled: true, autoAllowBashIfSandboxed: true } } : {}),
        },
      },
    },
  };
}

const CLIENT_ANSWERED: AgentProfile = { nativeModes: null, answersEdits: true };

export const AGENT_PROFILES: Record<AgentRuntimeVendor, AgentProfile> = {
  "claude-code": {
    nativeModes: {
      supervised: "default",
      auto_accept_edits: "acceptEdits",
      auto: "auto",
      full_access: "bypassPermissions",
    },
    isolationMeta: claudeIsolationMeta,
  },
  codex: {
    nativeModes: {
      supervised: "read-only",
      auto_accept_edits: "workspace-write",
      auto: "agent",
      full_access: "agent-full-access",
    },
  },
  copilot: {
    modeCategory: "permissions",
    nativeModes: {
      supervised: "off",
      auto_accept_edits: "off",
      auto: "auto",
      full_access: "on",
    },
    answersEdits: true,
  },
  cursor: CLIENT_ANSWERED,
  gemini: {
    nativeModes: {
      supervised: "default",
      auto_accept_edits: "autoEdit",
      full_access: "yolo",
    },
  },
  grok: CLIENT_ANSWERED,
  "mistral-vibe": {
    nativeModes: {
      supervised: "ask",
      auto_accept_edits: "accept-edits",
      full_access: "auto-approve",
    },
  },
  opencode: CLIENT_ANSWERED,
};

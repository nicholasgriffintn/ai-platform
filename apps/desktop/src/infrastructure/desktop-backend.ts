import {
  setDesktopExecutionBackend,
  type AgentWorkspaceOptions,
  type DesktopAgentSession,
  type DesktopBackend,
  type DesktopRun,
} from "@ngriffin_uk/polychat-library-chat";
import {
  agentBranchChangesSchema,
  agentTurnChangesSchema,
  agentWorktreeSchema,
  desktopEndpointSchema,
  desktopTerminalEventSchema,
  desktopTerminalSchema,
  desktopRuntimeReadinessSchema,
  desktopSessionTokenSchema,
  desktopStreamEventSchema,
  desktopToolResultSchema,
  agentDirectorySchema,
  agentThreadBindingSchema,
  agentToolStateSchema,
  discoveredModelSchema,
  localConversationSchema,
  localMessageSchema,
  type DesktopModelRunRequest,
  type AgentRuntimeVendor,
  type AgentThreadBinding,
  type DesktopSessionToken,
  type DesktopStreamEvent,
} from "@ngriffin_uk/polychat-schemas";
import { createAsyncEventQueue, generateId } from "@ngriffin_uk/polychat-utility-core";
import { getVersion } from "@tauri-apps/api/app";
import { Channel, invoke } from "@tauri-apps/api/core";
import z from "zod/v4";

import type { DesktopAnnouncement } from "./inbox-announcements";
import { notifyMachineEndpointsChanged } from "./machine-heartbeat-events";
import { describeRunFailure } from "./run-failures";

export const desktopDiagnosticsSchema = z.object({
  appVersion: z.string(),
  machineId: z.string().min(1),
  platform: z.enum(["macos", "windows", "linux"]),
  target: z.string(),
  apiBaseUrl: z.string(),
  databasePath: z.string(),
  endpointCount: z.number().int().nonnegative(),
  collectedAt: z.string(),
});

export type DesktopDiagnostics = z.infer<typeof desktopDiagnosticsSchema>;

export interface ConnectedDesktopBackend extends DesktopBackend {
  collectDiagnostics: () => Promise<DesktopDiagnostics>;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  announceAttention: (scope: string, items: DesktopAnnouncement[]) => Promise<number>;
  setAttentionBadge: (count: number) => Promise<void>;
  isSignedIn: () => Promise<boolean>;
  accessToken: () => Promise<DesktopSessionToken>;
}

const sessionDescriptorSchema = z.object({
  sessionKey: z.string().min(1),
  directoryPath: z.string().min(1),
  homePath: z.string().min(1),
  head: z.string().nullable(),
  adopted: z.boolean(),
  worktree: agentWorktreeSchema.nullable(),
});

const sessionEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ready"), sessionKey: z.string(), at: z.string() }),
  z.object({ type: z.literal("message"), sessionKey: z.string(), data: z.string() }),
  z.object({ type: z.literal("diagnostic"), sessionKey: z.string(), message: z.string() }),
  z.object({
    type: z.literal("exited"),
    sessionKey: z.string(),
    code: z.number().nullable(),
    at: z.string(),
  }),
]);

async function startAgentSession(
  driver: AgentRuntimeVendor,
  directoryId: string,
  conversationId: string,
  workspace: AgentWorkspaceOptions,
): Promise<DesktopAgentSession> {
  const clientVersion = await getVersion().catch(() => undefined);
  let lastDiagnostic: string | null = null;
  const lines = createAsyncEventQueue<string>();
  const channel = new Channel();

  // oxlint-disable-next-line unicorn/prefer-add-event-listener -- Tauri Channel exposes onmessage assignment as its API, not an EventTarget
  channel.onmessage = (raw) => {
    const event = sessionEventSchema.safeParse(raw);

    if (!event.success) {
      lastDiagnostic = "The desktop bridge sent an unreadable event.";

      return;
    }

    if (event.data.type === "message") {
      lines.push(event.data.data);

      return;
    }

    if (event.data.type === "diagnostic") {
      lastDiagnostic = event.data.message;

      return;
    }

    if (event.data.type === "exited") {
      lines.close();
    }
  };

  const descriptor = sessionDescriptorSchema.parse(
    await invoke("start_agent_session", {
      request: {
        driver,
        directoryId,
        conversationId,
        worktree: workspace.worktree,
      },
      onEvent: channel,
    }),
  );

  return {
    sessionKey: descriptor.sessionKey,
    clientVersion,
    directoryPath: descriptor.directoryPath,
    homePath: descriptor.homePath,
    head: descriptor.head,
    adopted: descriptor.adopted,
    worktree: descriptor.worktree,
    messages: lines.events,
    lastDiagnostic: () => lastDiagnostic,
    send: async (payload: string) => {
      await invoke("send_agent_session", { sessionKey: descriptor.sessionKey, payload });
    },
    stop: async () => {
      await invoke("stop_agent_session", { sessionKey: descriptor.sessionKey });
      lines.close();
    },
  };
}

export const tauriDesktopBackend: ConnectedDesktopBackend = {
  listEndpoints: async () => desktopEndpointSchema.array().parse(await invoke("list_endpoints")),
  saveEndpoint: async (endpoint, pairingSecret) => {
    await invoke("save_endpoint", { endpoint, pairingSecret: pairingSecret ?? null });
    notifyMachineEndpointsChanged();
  },
  forgetEndpoint: async (endpointId) => {
    await invoke("forget_endpoint", { endpointId });
    notifyMachineEndpointsChanged();
  },
  listConversations: async (accountId) =>
    localConversationSchema.array().parse(await invoke("list_conversations", { accountId })),
  saveConversation: async (conversation) => {
    await invoke("save_conversation", { conversation });
  },
  listMessages: async (conversationId) =>
    localMessageSchema.array().parse(await invoke("list_messages", { conversationId })),
  appendMessage: async (message) => {
    await invoke("append_message", { message });
  },
  collectDiagnostics: async () =>
    desktopDiagnosticsSchema.parse(await invoke("collect_diagnostics")),
  signIn: async () => {
    await invoke("sign_in");
  },
  signOut: async () => {
    await invoke("sign_out");
  },
  announceAttention: async (scope, items) =>
    z
      .number()
      .int()
      .nonnegative()
      .parse(await invoke("announce_attention", { scope, items })),
  setAttentionBadge: async (count) => {
    await invoke("set_attention_badge", { count });
  },
  isSignedIn: async () => z.boolean().parse(await invoke("is_signed_in")),
  accessToken: async () => desktopSessionTokenSchema.parse(await invoke("access_token")),
  probeEndpoint: async (endpoint, pairingSecret) =>
    desktopRuntimeReadinessSchema.parse(
      await invoke("probe_endpoint", {
        endpoint,
        pairingSecret: pairingSecret ?? null,
      }),
    ),
  discoverModels: async (endpointId) =>
    discoveredModelSchema.array().parse(await invoke("discover_models", { endpointId })),
  probeAgentTool: async (driver: AgentRuntimeVendor) =>
    agentToolStateSchema.parse(await invoke("probe_agent_tool", { driver })),
  startAgentSession,
  readAgentThread: async (conversationId: string) =>
    agentThreadBindingSchema
      .nullable()
      .parse((await invoke("read_agent_thread", { conversationId })) ?? null),
  saveAgentThread: async (binding: AgentThreadBinding) => {
    await invoke("save_agent_thread", { binding });
  },
  forgetAgentThread: async (conversationId: string) => {
    await invoke("forget_agent_thread", { conversationId });
  },
  listAgentDirectories: async () =>
    agentDirectorySchema.array().parse(await invoke("list_agent_directories")),
  runLocalTool: async (request) =>
    desktopToolResultSchema.parse(await invoke("run_local_tool", { request })),
  pickAgentDirectory: async () =>
    z
      .string()
      .nullable()
      .parse(await invoke("pick_agent_directory")),
  saveAgentDirectory: async (path) =>
    agentDirectorySchema.parse(await invoke("save_agent_directory", { path })),
  ensureWorkDirectory: async (name) =>
    agentDirectorySchema.parse(await invoke("ensure_work_directory", { name })),
  agentWorktree: async (directoryId, conversationId) =>
    agentWorktreeSchema
      .nullable()
      .parse(await invoke("agent_worktree", { directoryId, conversationId })),
  snapshotAgentWorkspace: async (directoryId, conversationId) =>
    z
      .string()
      .nullable()
      .parse(await invoke("agent_snapshot", { directoryId, conversationId })),
  agentTurnChanges: async (directoryId, conversationId, from, to) =>
    agentTurnChangesSchema.parse(
      await invoke("agent_turn_changes", { directoryId, conversationId, from, to }),
    ),
  commitAgentWorktree: async (directoryId, conversationId, message) =>
    z.string().parse(await invoke("agent_commit", { directoryId, conversationId, message })),
  agentBranchChanges: async (directoryId, conversationId) =>
    agentBranchChangesSchema.parse(
      await invoke("agent_branch_changes", { directoryId, conversationId }),
    ),
  openTerminal: async (request, onEvent) => {
    const channel = new Channel();

    channel.onmessage = (raw) => {
      const event = desktopTerminalEventSchema.safeParse(raw);

      if (event.success) {
        onEvent(event.data);
      }
    };

    return desktopTerminalSchema.parse(
      await invoke("terminal_open", { request, onEvent: channel }),
    );
  },
  writeTerminal: async (terminalId, data) => {
    await invoke("terminal_write", { terminalId, data });
  },
  resizeTerminal: async (terminalId, cols, rows) => {
    await invoke("terminal_resize", { terminalId, cols, rows });
  },
  closeTerminal: async (terminalId) => {
    await invoke("terminal_close", { terminalId });
  },
  revokeAgentDirectory: async (directoryId) => {
    await invoke("revoke_agent_directory", { directoryId });
  },
  startModelRun: async (request: DesktopModelRunRequest): Promise<DesktopRun> => {
    const runId = generateId();
    const queue = createAsyncEventQueue<DesktopStreamEvent>();
    const channel = new Channel();

    const fail = (cause: unknown) => {
      queue.push({
        type: "failed",
        runId,
        failure: "unknown",
        message: describeRunFailure(cause),
      });
      queue.close();
    };

    // oxlint-disable-next-line unicorn/prefer-add-event-listener -- Tauri Channel exposes onmessage assignment as its API, not an EventTarget
    channel.onmessage = (raw) => {
      const event = desktopStreamEventSchema.safeParse(raw);

      if (!event.success) {
        fail("The desktop bridge sent an event this version cannot read.");

        return;
      }

      queue.push(event.data);

      if (event.data.type === "finished" || event.data.type === "failed") {
        queue.close();
      }
    };

    void invoke("start_model_run", { runId, request, onEvent: channel }).catch(fail);

    return {
      runId,
      cancel: () => {
        void invoke("cancel_model_run", { runId });
      },
      events: queue.events,
    };
  },
};

setDesktopExecutionBackend(tauriDesktopBackend);

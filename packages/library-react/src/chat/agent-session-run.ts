import {
  isAgentRequestError,
  type AgentMcpServer,
  type DesktopBackend,
} from "@ngriffin_uk/polychat-library-chat";
import {
  agentRuntimeVendorSchema,
  type AgentApproval,
  type AgentApprovalDecision,
  type AgentItem,
  type AgentThreadBinding,
  type AgentTokenUsage,
  type AgentTurnChanges,
  type PermissionMode,
  type ReasoningEffort,
} from "@ngriffin_uk/polychat-schemas";
import { abortable, reverseCopy } from "@ngriffin_uk/polychat-utility-core";

import { toRunMessages } from "../lib/run-messages.js";
import { agentSessions, type AgentSessionHost } from "./agent-session-host.js";
import type { DeviceModelRunOptions } from "./device-run.js";

export interface AgentSessionRunOptions extends Omit<DeviceModelRunOptions, "backend"> {
  backend: SessionBackend;
  permissionMode: PermissionMode;
  reasoningEffort: ReasoningEffort | null;
  selectedModel: string | null;
  sessionContinuation?: {
    mode: "resume" | "fresh";
    bindingConversationId: string;
    requireBinding: boolean;
  };
  defaultDirectoryId?: string | null;
  isolation?: { mcpServers: readonly AgentMcpServer[] };
  clientVersion?: string;
  onStatus: (message: string) => void;
  onItem?: (item: AgentItem) => void;
  onReasoning?: (delta: string) => void;
  onChanges?: (changes: AgentTurnChanges) => void;
  onUsage?: (usage: AgentTokenUsage) => void;
  onApproval?: (
    approval: AgentApproval,
    answer: (decision: AgentApprovalDecision) => Promise<void>,
  ) => void;
  onApprovalResolved?: (requestId: string) => void;
}

export type SessionBackend = Pick<
  DesktopBackend,
  | "startAgentSession"
  | "readAgentThread"
  | "saveAgentThread"
  | "pickAgentDirectory"
  | "saveAgentDirectory"
  | "probeAgentTool"
  | "snapshotAgentWorkspace"
  | "agentTurnChanges"
>;

function turnPrompt(messages: DeviceModelRunOptions["messages"], resumed: boolean): string {
  const runMessages = toRunMessages(messages);
  const latest = reverseCopy(runMessages).find((message) => message.role === "user");

  return resumed && latest
    ? latest.content
    : runMessages.map((message) => message.content).join("\n\n");
}

async function resolveDirectoryId(
  backend: SessionBackend,
  binding: AgentThreadBinding | null,
  onStatus: (message: string) => void,
  modelName: string,
  defaultDirectoryId: string | null,
): Promise<string> {
  if (binding) {
    return binding.directoryId;
  }

  if (defaultDirectoryId) {
    return defaultDirectoryId;
  }

  onStatus(`Choose the project folder where ${modelName} should work with your files.`);
  const path = await backend.pickAgentDirectory();

  if (!path) {
    throw new Error("Choose a working folder to start the agent.");
  }

  return (await backend.saveAgentDirectory(path)).id;
}

function snapshotWorkspace(
  options: AgentSessionRunOptions,
  directoryId: string,
): Promise<string | null> {
  return options.onChanges
    ? options.backend.snapshotAgentWorkspace(directoryId, options.conversationId).catch(() => null)
    : Promise.resolve(null);
}

async function reportTurnChanges(
  options: AgentSessionRunOptions,
  directoryId: string,
  before: string | null,
): Promise<void> {
  const after = before ? await snapshotWorkspace(options, directoryId) : null;

  if (!before || !after || before === after) {
    return;
  }

  const changes = await options.backend
    .agentTurnChanges(directoryId, options.conversationId, before, after)
    .catch(() => null);

  if (changes && changes.files.length > 0) {
    options.onChanges?.(changes);
  }
}

async function openThread(
  host: AgentSessionHost,
  options: AgentSessionRunOptions,
  storedThreadId: string | null,
): Promise<{ threadId: string; resumed: boolean }> {
  const input = {
    cwd: host.directoryPath,
    permissionMode: options.permissionMode,
    model: options.selectedModel,
    reasoningEffort: options.reasoningEffort,
    ...(options.isolation
      ? {
          mcpServers: options.isolation.mcpServers,
          isolation: {
            homePath: host.homePath,
            sandboxed: options.permissionMode === "auto_accept_edits",
          },
        }
      : {}),
  };

  if (storedThreadId) {
    try {
      await host.adapter.resumeThread(storedThreadId, input);

      return { threadId: storedThreadId, resumed: true };
    } catch (cause) {
      if (options.sessionContinuation?.requireBinding || !isAgentRequestError(cause)) {
        throw cause;
      }
    }
  }

  return { threadId: await host.adapter.startThread(input), resumed: false };
}

export async function streamAgentSessionRun(options: AgentSessionRunOptions): Promise<string> {
  const driver = agentRuntimeVendorSchema.parse(options.model.matchingModel);
  const modelName = options.model.name ?? driver;
  const probe = await options.backend.probeAgentTool(driver);

  if (probe.state === "runtime_missing") {
    throw new Error(`Install Node.js 22 or later to run ${modelName}.`);
  }

  if (probe.state !== "ready") {
    throw new Error(`Configure and sign in to ${modelName} before sending.`);
  }

  options.signal.throwIfAborted();
  const continuation = options.sessionContinuation;
  const bindingConversationId = continuation?.bindingConversationId ?? options.conversationId;
  const stored = await options.backend.readAgentThread(bindingConversationId);
  const binding = stored?.conversationId === bindingConversationId ? stored : null;
  const storedThreadId = binding?.driver === driver ? binding.threadId : null;

  if (continuation?.requireBinding && !binding) {
    throw new Error("The native workspace binding is unavailable.");
  }

  if (continuation?.mode === "resume" && continuation.requireBinding && !storedThreadId) {
    throw new Error("The native session binding is no longer compatible.");
  }

  const directoryId = await resolveDirectoryId(
    options.backend,
    binding,
    options.onStatus,
    modelName,
    options.defaultDirectoryId ?? null,
  );

  options.signal.throwIfAborted();
  options.onStatus(`Starting ${modelName}…`);
  const host = await agentSessions.acquire(
    options.backend,
    {
      conversationId: options.conversationId,
      driver,
      directoryId,
      ...(options.isolation
        ? {
            isolation: {
              sandboxed: options.permissionMode === "auto_accept_edits",
              mcpServers: options.isolation.mcpServers,
            },
          }
        : {}),
    },
    options.clientVersion,
  );

  let text = "";
  const stopListening = host.listen((event) => {
    switch (event.type) {
      case "message.delta":
        text += event.delta;
        options.onContent(text);
        break;
      case "reasoning.delta":
        options.onReasoning?.(event.delta);
        break;
      case "item.updated":
        options.onItem?.(event.item);
        break;
      case "usage.updated":
        options.onUsage?.(event.usage);
        break;
      case "approval.resolved":
        options.onApprovalResolved?.(event.requestId);
        break;
      case "approval.requested":
        options.onApproval?.(event.approval, (decision) =>
          host.adapter.answerApproval(event.approval.requestId, decision),
        );
        break;
    }
  });

  try {
    const { threadId, resumed } = await abortable(
      openThread(host, options, continuation?.mode === "fresh" ? null : storedThreadId),
      options.signal,
    );

    await options.backend.saveAgentThread({
      conversationId: options.conversationId,
      driver,
      directoryId,
      threadId,
      model: options.selectedModel,
      reasoningEffort: options.reasoningEffort,
      permissionMode: options.permissionMode,
      updatedAt: new Date().toISOString(),
    });

    options.onStatus(`${modelName} is working in ${host.directoryPath}.`);
    const before = await snapshotWorkspace(options, directoryId);

    options.signal.throwIfAborted();
    const interrupt = () => {
      void host.adapter.interrupt(threadId).catch(() => undefined);
    };

    options.signal.addEventListener("abort", interrupt, { once: true });

    try {
      await abortable(
        host.adapter.runTurn(threadId, turnPrompt(options.messages, resumed)),
        options.signal,
      );
    } finally {
      options.signal.removeEventListener("abort", interrupt);
      await reportTurnChanges(options, directoryId, before);
    }

    return text;
  } finally {
    stopListening();
  }
}

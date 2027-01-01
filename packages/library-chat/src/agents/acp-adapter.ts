import {
  client,
  methods,
  PROTOCOL_VERSION,
  RequestError,
  type AnyMessage,
  type InitializeResponse,
  type McpServer,
  type NewSessionRequest,
  type NewSessionResponse,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type SessionConfigOption,
  type SessionNotification,
  type Usage,
} from "@agentclientprotocol/sdk/unstable";
import type {
  AgentApprovalDecision,
  AgentRuntimeVendor,
  AgentSessionEvent,
  AgentTokenUsage,
  PermissionMode,
  ReasoningEffort,
} from "@ngriffin_uk/polychat-schemas";
import {
  generateId,
  isRecord,
  rejectAfter,
  safeParseJson,
} from "@ngriffin_uk/polychat-utility-core";

import { findPermissionOption, isAllowedByMode, readApproval } from "./acp-approvals.js";
import { createToolCallTracker } from "./acp-items.js";
import { AGENT_PROFILES, type AgentIsolation } from "./agent-profiles.js";

export interface AgentMcpServer {
  name: string;
  url: string;
  headers: Record<string, string>;
}

export interface AgentThreadInput {
  cwd: string;
  permissionMode: PermissionMode;
  model: string | null;
  reasoningEffort: ReasoningEffort | null;
  mcpServers?: readonly AgentMcpServer[];
  isolation?: AgentIsolation;
}

export interface AgentSessionAdapter {
  startThread(input: AgentThreadInput): Promise<string>;
  resumeThread(threadId: string, input: AgentThreadInput): Promise<void>;
  runTurn(threadId: string, prompt: string): Promise<void>;
  interrupt(threadId: string): Promise<void>;
  answerApproval(requestId: string, decision: AgentApprovalDecision): Promise<void>;
  receive(line: string): void;
  close(reason: string): void;
}

export interface AcpAdapterOptions {
  driver: AgentRuntimeVendor;
  send: (payload: string) => Promise<void>;
  emit: (event: AgentSessionEvent) => void;
  clientVersion?: string;
}

interface PendingApproval {
  request: RequestPermissionRequest;
  resolve: (response: RequestPermissionResponse) => void;
}

interface ActiveThread {
  id: string;
  cwd: string;
  permissionMode: PermissionMode;
  configOptions: SessionConfigOption[];
  modeIds: string[];
}

const START_TIMEOUT_MS = 180_000;
const CANCELLED: RequestPermissionResponse = { outcome: { outcome: "cancelled" } };

const STOP_MESSAGES = {
  max_tokens: "The agent reached its output limit before finishing.",
  max_turn_requests: "The agent reached its step limit before finishing.",
  refusal: "The agent declined to continue.",
  cancelled: "The turn was cancelled.",
} as const;

export function isAgentRequestError(error: unknown): boolean {
  return error instanceof RequestError;
}

function optionValues(option: SessionConfigOption): string[] {
  if (option.type !== "select") {
    return [];
  }

  return option.options.flatMap((entry) =>
    "value" in entry ? [entry.value] : entry.options.map((nested) => nested.value),
  );
}

function toMcpServers(servers: readonly AgentMcpServer[] = []): McpServer[] {
  return servers.map(({ name, url, headers }) => ({
    type: "http",
    name,
    url,
    headers: Object.entries(headers).map(([header, value]) => ({ name: header, value })),
  }));
}

function addUsage(total: AgentTokenUsage, usage: Usage): AgentTokenUsage {
  const cachedInputTokens = usage.cachedReadTokens ?? 0;
  const cacheWriteInputTokens = usage.cachedWriteTokens ?? 0;
  const reasoningOutputTokens = usage.thoughtTokens ?? 0;

  return {
    inputTokens:
      total.inputTokens +
      Math.max(0, (usage.inputTokens ?? 0) - cachedInputTokens - cacheWriteInputTokens),
    cachedInputTokens: total.cachedInputTokens + cachedInputTokens,
    cacheWriteInputTokens: total.cacheWriteInputTokens + cacheWriteInputTokens,
    outputTokens:
      total.outputTokens + Math.max(0, (usage.outputTokens ?? 0) - reasoningOutputTokens),
    reasoningOutputTokens: total.reasoningOutputTokens + reasoningOutputTokens,
  };
}

const NO_USAGE: AgentTokenUsage = {
  inputTokens: 0,
  cachedInputTokens: 0,
  cacheWriteInputTokens: 0,
  outputTokens: 0,
  reasoningOutputTokens: 0,
};

export function createAcpAdapter(options: AcpAdapterOptions): AgentSessionAdapter {
  const profile = AGENT_PROFILES[options.driver];
  const approvals = new Map<string, PendingApproval>();
  const toolCalls = createToolCallTracker();
  let incoming: ReadableStreamDefaultController<AnyMessage> | undefined;
  let initialised: Promise<InitializeResponse> | undefined;
  let thread: ActiveThread | undefined;
  let turn: Promise<void> | undefined;
  let listening = false;
  let usage = NO_USAGE;
  let messageId: string | null = null;
  let wroteText = false;

  const settleApprovals = () => {
    for (const [requestId, approval] of approvals) {
      approval.resolve(CANCELLED);
      options.emit({ type: "approval.resolved", requestId });
    }

    approvals.clear();
  };

  const requestPermission = (
    request: RequestPermissionRequest,
  ): RequestPermissionResponse | Promise<RequestPermissionResponse> => {
    if (!listening || !thread) {
      return CANCELLED;
    }

    const allowed = findPermissionOption(request.options, "accept");

    if (
      profile.answersEdits &&
      allowed &&
      isAllowedByMode(request.toolCall, thread.permissionMode, thread.cwd)
    ) {
      return { outcome: { outcome: "selected", optionId: allowed.optionId } };
    }

    const requestId = generateId();
    const { cwd } = thread;

    return new Promise((resolve) => {
      approvals.set(requestId, { request, resolve });
      options.emit({
        type: "approval.requested",
        approval: readApproval(requestId, request, cwd),
      });
    });
  };

  const applyUpdate = ({ sessionId, update }: SessionNotification) => {
    if (update.sessionUpdate === "config_option_update" && sessionId === thread?.id) {
      thread.configOptions = update.configOptions;

      return;
    }

    if (!listening || sessionId !== thread?.id) {
      return;
    }

    switch (update.sessionUpdate) {
      case "agent_message_chunk": {
        if (update.content.type !== "text" || !update.content.text) {
          return;
        }

        const startsMessage = wroteText && (update.messageId ?? null) !== messageId;

        messageId = update.messageId ?? null;
        wroteText = true;
        options.emit({
          type: "message.delta",
          delta: startsMessage ? `\n\n${update.content.text}` : update.content.text,
        });

        return;
      }

      case "agent_thought_chunk":
        if (update.content.type === "text") {
          options.emit({ type: "reasoning.delta", delta: update.content.text });
        }

        return;
      case "tool_call":
      case "tool_call_update": {
        const item = toolCalls.apply(update);

        if (item) {
          options.emit({ type: "item.updated", item });
        }

        return;
      }

      case "token_usage":
        usage = addUsage(usage, update.usage);
        options.emit({ type: "usage.updated", usage });

        return;
      default:
        return;
    }
  };

  const connection = client({ name: "polychat" })
    .onRequest(methods.client.session.requestPermission, ({ params }) => requestPermission(params))
    .onNotification(methods.client.session.update, ({ params }) => applyUpdate(params))
    .connect({
      readable: new ReadableStream<AnyMessage>({
        start: (controller) => {
          incoming = controller;
        },
      }),
      writable: new WritableStream<AnyMessage>({
        write: (message) => options.send(JSON.stringify(message)),
      }),
    });
  const { agent } = connection;

  const withinStartTimeout = <T>(promise: Promise<T>): Promise<T> =>
    rejectAfter(promise, START_TIMEOUT_MS, "The agent took too long to start.");

  const initialise = (): Promise<InitializeResponse> => {
    initialised ??= withinStartTimeout(
      agent.request(methods.agent.initialize, {
        protocolVersion: PROTOCOL_VERSION,
        clientInfo: {
          name: "polychat",
          title: "Polychat",
          version: options.clientVersion?.trim() || "0.0.0",
        },
        clientCapabilities: { session: { tokenUsage: {} } },
      }),
    );

    return initialised;
  };

  const sessionParams = (input: AgentThreadInput): NewSessionRequest => ({
    cwd: input.cwd,
    mcpServers: toMcpServers(input.mcpServers),
    ...(input.isolation && profile.isolationMeta
      ? { _meta: profile.isolationMeta(input.isolation) }
      : {}),
  });

  const activate = (
    id: string,
    input: AgentThreadInput,
    session: Pick<NewSessionResponse, "configOptions" | "modes"> | null | undefined,
  ): ActiveThread => {
    thread = {
      id,
      cwd: input.cwd,
      permissionMode: input.permissionMode,
      configOptions: session?.configOptions ?? [],
      modeIds: session?.modes?.availableModes.map((mode) => mode.id) ?? [],
    };

    return thread;
  };

  const selectOption = async (
    active: ActiveThread,
    category: string,
    value: string,
  ): Promise<boolean> => {
    const option = active.configOptions.find((candidate) => candidate.category === category);

    if (!option || !optionValues(option).includes(value)) {
      return false;
    }

    if (option.currentValue !== value) {
      const response = await agent.request(methods.agent.session.setConfigOption, {
        sessionId: active.id,
        configId: option.id,
        value,
      });

      active.configOptions = response.configOptions;
    }

    return true;
  };

  const selectMode = async (active: ActiveThread, mode: PermissionMode) => {
    if (!profile.nativeModes) {
      return;
    }

    const nativeMode = profile.nativeModes[mode];

    if (nativeMode && (await selectOption(active, profile.modeCategory ?? "mode", nativeMode))) {
      return;
    }

    if (!nativeMode || !active.modeIds.includes(nativeMode)) {
      throw new Error("This agent does not offer the selected permission mode.");
    }

    await agent.request(methods.agent.session.setMode, {
      sessionId: active.id,
      modeId: nativeMode,
    });
  };

  const configure = async (active: ActiveThread, input: AgentThreadInput) => {
    active.permissionMode = input.permissionMode;

    if (input.model && !(await selectOption(active, "model", input.model))) {
      throw new Error(`This agent does not offer ${input.model}.`);
    }

    if (input.reasoningEffort) {
      await selectOption(active, "thought_level", input.reasoningEffort);
    }

    await selectMode(active, input.permissionMode);
  };

  const restore = async (threadId: string, input: AgentThreadInput) => {
    const { agentCapabilities } = await initialise();
    const params = { sessionId: threadId, ...sessionParams(input) };

    if (agentCapabilities?.sessionCapabilities?.resume) {
      const resuming = agent.request(methods.agent.session.resume, params);

      return withinStartTimeout(resuming);
    }

    if (agentCapabilities?.loadSession) {
      const loading = agent.request(methods.agent.session.load, params);

      return withinStartTimeout(loading);
    }

    throw new RequestError(-32601, "This agent cannot resume a session.");
  };

  const startTurn = async (threadId: string, prompt: string) => {
    usage = NO_USAGE;
    messageId = null;
    wroteText = false;
    toolCalls.clear();
    listening = true;

    try {
      const { stopReason } = await agent.request(methods.agent.session.prompt, {
        sessionId: threadId,
        prompt: [{ type: "text", text: prompt }],
      });

      if (stopReason !== "end_turn") {
        throw new Error(STOP_MESSAGES[stopReason]);
      }
    } finally {
      listening = false;
      settleApprovals();
    }
  };

  const interrupt = async (threadId: string) => {
    listening = false;
    settleApprovals();
    await agent.notify(methods.agent.session.cancel, { sessionId: threadId });
  };

  return {
    async startThread(input) {
      await initialise();
      const starting = agent.request(methods.agent.session.new, sessionParams(input));
      const session = await withinStartTimeout(starting);

      await configure(activate(session.sessionId, input, session), input);

      return session.sessionId;
    },

    async resumeThread(threadId, input) {
      const active =
        thread?.id === threadId
          ? thread
          : activate(threadId, input, await restore(threadId, input));

      await configure(active, input);
    },

    async runTurn(threadId, prompt) {
      await turn?.catch(() => undefined);
      turn = startTurn(threadId, prompt);
      await turn;
    },

    interrupt,

    async answerApproval(requestId, decision) {
      const approval = approvals.get(requestId);

      if (!approval) {
        throw new Error("That approval is no longer waiting for an answer.");
      }

      if (decision === "cancel") {
        await interrupt(approval.request.sessionId);

        return;
      }

      const option = findPermissionOption(approval.request.options, decision);

      if (!option && decision !== "decline") {
        throw new Error("The agent does not offer that answer.");
      }

      approvals.delete(requestId);
      approval.resolve(
        option ? { outcome: { outcome: "selected", optionId: option.optionId } } : CANCELLED,
      );
      options.emit({ type: "approval.resolved", requestId });
    },

    receive(line) {
      const message = safeParseJson<AnyMessage>(line);

      if (isRecord(message) && !connection.signal.aborted) {
        incoming?.enqueue(message);
      }
    },

    close(reason) {
      listening = false;
      settleApprovals();
      connection.close(new Error(reason));
    },
  };
}

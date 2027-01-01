import { Agent, type AgentTurnContext } from "@earendil-works/pi-agent-core";
import {
  buildSandboxAgentSystemPrompt,
  buildSandboxKickoffPrompt,
  getPromptText,
  renderPrompt,
} from "@ngriffin_uk/polychat-ai-prompts";
import { throwIfAborted, type WorkspaceToolTarget } from "@ngriffin_uk/polychat-library-sandbox";
import type {
  SandboxModelSettings,
  SandboxTaskType,
  SandboxTrustLevel,
} from "@ngriffin_uk/polychat-schemas";
import { truncateText } from "@ngriffin_uk/polychat-utility-core";

import { MAX_AGENT_STEPS, MAX_EMPTY_RESPONSES } from "../../../../config/agent";
import type { TaskEvent } from "../../../../types";
import { formatCommandResult } from "../commands";
import type { RunControlClient } from "../run-control-client";
import { createCommandRunner, type ExecutedCommand } from "./command-runner";
import { createContextTrimmer } from "./context";
import { createPolychatModel } from "./model";
import { createCodingAgentTools } from "./tools";

const REPOSITORY_INSTRUCTION_FILES = ["AGENTS.md", "CLAUDE.md"];
const MAX_REPOSITORY_INSTRUCTION_CHARS = 20_000;
const MAX_TURN_MESSAGE_CHARS = 2_000;
const READ_ONLY_TASKS = new Set<SandboxTaskType>(["code-review", "test-suite"]);

export interface CodingAgentParams {
  sandbox: WorkspaceToolTarget;
  api: Pick<Fetcher, "fetch">;
  userToken: string;
  model: string;
  modelContextWindow?: number;
  modelSettings?: SandboxModelSettings;
  repoDisplayName: string;
  repoTargetDir: string;
  task: string;
  taskType: SandboxTaskType;
  trustLevel: SandboxTrustLevel;
  executionLogs: string[];
  emit: (event: TaskEvent) => Promise<void>;
  approvalClient?: RunControlClient;
  abortSignal?: AbortSignal;
  checkpoint: (abortMessage: string) => Promise<void>;
  redactionSecrets: readonly string[];
  environmentVariables?: Record<string, string>;
  environmentVariableNames: readonly string[];
}

export interface CodingAgentResult {
  summary: string;
  commands: readonly ExecutedCommand[];
}

async function readRepositoryInstructions(
  sandbox: WorkspaceToolTarget,
  repoTargetDir: string,
): Promise<string | undefined> {
  for (const name of REPOSITORY_INSTRUCTION_FILES) {
    const content = await sandbox.readFile(`${repoTargetDir}/${name}`).catch(() => "");

    if (content.trim()) {
      return truncateText(content.trim(), MAX_REPOSITORY_INSTRUCTION_CHARS);
    }
  }

  return undefined;
}

function messageText(message: AgentTurnContext["message"]): string {
  return message.content
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("")
    .trim();
}

export async function runCodingAgent(params: CodingAgentParams): Promise<CodingAgentResult> {
  const { sandbox, repoTargetDir, emit, approvalClient, abortSignal } = params;
  const readOnly = READ_ONLY_TASKS.has(params.taskType);
  const polychat = createPolychatModel({
    modelId: params.model,
    contextWindow: params.modelContextWindow,
    settings: params.modelSettings,
    userToken: params.userToken,
    api: params.api,
  });
  const repositoryInstructions = await readRepositoryInstructions(sandbox, repoTargetDir);
  let step = 1;
  let emptyResponses = 0;
  let instructionCursor = 0;
  let auditedCommands = 0;
  let summary = "";
  let failure: unknown;

  const fail = (error: unknown) => {
    failure ??= error;
    agent.abort();
  };

  const checkpoint = async (message: string) => {
    try {
      await params.checkpoint(message);
      throwIfAborted(abortSignal, message);
    } catch (error) {
      fail(error);
      throw error;
    }
  };

  const runner = createCommandRunner({ ...params, readOnly, checkpoint });
  const steer = (content: string) => agent.steer({ role: "user", content, timestamp: Date.now() });

  const takeInstructions = async () => {
    const instructions =
      (await approvalClient?.listInstructions(instructionCursor, abortSignal)) ?? [];

    for (const { index, instruction } of instructions) {
      const { kind, command } = instruction;

      if (index <= instructionCursor) {
        continue;
      }

      instructionCursor = index;

      if (kind !== "message" && kind !== "continue" && kind !== "run_command") {
        continue;
      }

      const content = instruction.content?.trim();

      await emit({
        type: "run_instruction_received",
        agentStep: step,
        instructionId: instruction.id,
        instructionKind: kind,
        ...(content ? { instructionContent: content.slice(0, 500) } : {}),
        message: "Instruction received by worker",
      });

      if (kind === "run_command") {
        if (command) {
          steer(
            await runner.run(command, { step }).then(
              (result) => formatCommandResult(command, result),
              (error: unknown) => (error instanceof Error ? error.message : String(error)),
            ),
          );
        }
      } else if (content) {
        steer(
          renderPrompt(
            kind === "continue"
              ? "sandbox/notice/operator-guidance"
              : "sandbox/notice/operator-message",
            { content },
          ),
        );
      } else if (kind === "continue") {
        steer(getPromptText("sandbox/notice/operator-continuation"));
      }
    }
  };

  const assessGoal = async () => {
    const progressed = runner.executed.length > auditedCommands;

    auditedCommands = runner.executed.length;

    const decision = await approvalClient?.recordGoalIteration(
      { summary, producedEvidence: progressed, calledTool: progressed },
      abortSignal,
    );

    if (decision?.shouldContinue) {
      await emit({
        type: "run_goal_continued",
        commandCount: runner.executed.length,
        message: "Run goal is not satisfied yet; continuing",
      });
      steer(decision.instruction ?? getPromptText("sandbox/notice/operator-continuation"));
    }
  };

  const finishTurn = async ({ message, toolResults }: AgentTurnContext) => {
    if (message.stopReason === "aborted") {
      return;
    }

    if (message.stopReason === "error") {
      throw polychat.toError(message.errorMessage);
    }

    await checkpoint("Sandbox run cancelled while the agent was working");

    const text = messageText(message);

    await emit({
      type: "agent_turn",
      agentStep: step,
      toolNames: toolResults.map((result) => result.toolName),
      ...(text ? { message: truncateText(text, MAX_TURN_MESSAGE_CHARS) } : {}),
    });
    await takeInstructions();

    if (toolResults.length > 0) {
      emptyResponses = 0;
    } else if (text) {
      emptyResponses = 0;
      summary = text;

      if (!agent.hasQueuedMessages()) {
        await assessGoal();
      }
    } else if (!agent.hasQueuedMessages()) {
      emptyResponses += 1;

      if (emptyResponses >= MAX_EMPTY_RESPONSES) {
        throw new Error("Agent returned neither a tool call nor a response");
      }

      steer(getPromptText("sandbox/notice/operator-continuation"));
    }

    if (step >= MAX_AGENT_STEPS && (toolResults.length > 0 || agent.hasQueuedMessages())) {
      throw new Error(`Agent exceeded its limit of ${MAX_AGENT_STEPS} steps`);
    }

    step += 1;
  };

  const agent = new Agent({
    initialState: {
      systemPrompt: buildSandboxAgentSystemPrompt({
        repoTargetDir,
        readOnly,
        repositoryInstructions,
      }),
      model: polychat.model,
      tools: createCodingAgentTools({
        repoTargetDir,
        readOnly,
        target: sandbox,
        commandTarget: {
          exec: async (command, options) => ({
            timedOut: false,
            ...(await runner.run(command, { ...options, step })),
          }),
          readFile: (path) => sandbox.readFile(path),
          writeFile: (path, content) => sandbox.writeFile(path, content),
        },
        beforeRun: () => checkpoint("Sandbox run cancelled before a tool call"),
        redactionSecrets: params.redactionSecrets,
        onPlan: (plan) => emit({ type: "plan_updated", agentStep: step, plan }),
      }),
    },
    streamFn: polychat.stream,
    steeringMode: "all",
    transformContext: createContextTrimmer(polychat.model.contextWindow),
    finishTurn: async (turn) => {
      try {
        await finishTurn(turn);
      } catch (error) {
        fail(error);

        return { action: "end" };
      }

      return undefined;
    },
  });

  agent.subscribe(async (event) => {
    if (event.type === "turn_start") {
      await emit({ type: "agent_step_started", agentStep: step });
    } else if (event.type === "tool_execution_start" && event.toolName === "read_file") {
      await emit({ type: "file_read", agentStep: step, path: String(event.args?.path ?? "") });
    }
  });

  const abort = () => agent.abort();

  abortSignal?.addEventListener("abort", abort, { once: true });

  try {
    await checkpoint("Sandbox run cancelled before the agent started");
    await takeInstructions();
    await agent.prompt(
      buildSandboxKickoffPrompt({
        repoName: params.repoDisplayName,
        taskType: params.taskType,
        task: params.task,
      }),
    );
  } finally {
    abortSignal?.removeEventListener("abort", abort);
  }

  if (failure) {
    throw failure;
  }

  throwIfAborted(abortSignal, "Sandbox run cancelled while the agent was working");

  if (agent.state.errorMessage) {
    throw polychat.toError(agent.state.errorMessage);
  }

  await emit({ type: "agent_finished", commandCount: runner.executed.length });

  return { summary, commands: runner.executed };
}

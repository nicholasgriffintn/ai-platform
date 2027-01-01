import { renderPrompt } from "@ngriffin_uk/polychat-ai-prompts";
import { redactSandboxOutput } from "@ngriffin_uk/polychat-library-sandbox";
import type { SandboxTrustLevel } from "@ngriffin_uk/polychat-schemas";
import { quoteShellArgument } from "@ngriffin_uk/polychat-utility-core";

import type { TaskEvent } from "../../../../types";
import {
  assertSafeCommand,
  formatCommandResult,
  getCommandRiskLevel,
  runSandboxCommand,
  type SandboxCommandResult,
  type SandboxExecInstance,
} from "../commands";
import type { RunControlClient } from "../run-control-client";
import { withSandboxEnvironment } from "../sandbox-environment-runtime";
import { resolveCommandApproval } from "./command-approval";

export interface ExecutedCommand {
  command: string;
  cwd: string;
  result: SandboxCommandResult;
}

export interface CommandRunner {
  readonly executed: readonly ExecutedCommand[];
  run(
    command: string,
    options: { step: number; cwd?: string; timeoutMs?: number },
  ): Promise<SandboxCommandResult>;
}

export function createCommandRunner(params: {
  sandbox: SandboxExecInstance;
  repoTargetDir: string;
  readOnly: boolean;
  trustLevel: SandboxTrustLevel;
  executionLogs: string[];
  emit: (event: TaskEvent) => Promise<void>;
  approvalClient?: RunControlClient;
  abortSignal?: AbortSignal;
  checkpoint: (abortMessage: string) => Promise<void>;
  redactionSecrets: readonly string[];
  environmentVariables?: Record<string, string>;
  environmentVariableNames: readonly string[];
}): CommandRunner {
  const { trustLevel, emit, abortSignal, redactionSecrets } = params;
  const executed: ExecutedCommand[] = [];

  return {
    executed,
    async run(command, { step, cwd = params.repoTargetDir, timeoutMs }) {
      const approval = await resolveCommandApproval({
        command,
        riskLevel: getCommandRiskLevel(command),
        trustLevel,
        agentStep: step,
        emit,
        approvalClient: params.approvalClient,
        abortSignal,
        guardExecution: params.checkpoint,
      });

      if (approval.rejected) {
        throw new Error(
          renderPrompt("sandbox/notice/approval-rejected", {
            command,
            reason: approval.rejectedMessage ?? "No decision details provided.",
          }),
        );
      }

      try {
        assertSafeCommand(command, {
          readOnly: params.readOnly,
          trustLevel,
          allowNetwork: approval.allowNetwork,
          allowRisky: approval.allowRisky,
        });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Command blocked by sandbox policy";

        await emit({ type: "command_failed", command, agentStep: step, error: message });

        throw new Error(
          renderPrompt("sandbox/notice/command-blocked", { command, error: message }),
          { cause: error },
        );
      }

      const entry = { command, commandIndex: executed.length + 1, agentStep: step };

      await emit({ type: "command_started", ...entry });

      const result = await runSandboxCommand(
        params.sandbox,
        `cd ${quoteShellArgument(cwd)} && ${withSandboxEnvironment(command, params.environmentVariables, params.environmentVariableNames)}`,
        {
          abortSignal,
          redactionSecrets,
          ...(timeoutMs !== undefined ? { timeoutMs } : {}),
          onOutput: (output) =>
            emit({
              type: "command_output",
              ...entry,
              stream: output.stream,
              output: redactSandboxOutput(output.data, redactionSecrets),
            }),
        },
      );

      executed.push({ command, cwd, result });
      params.executionLogs.push(formatCommandResult(command, result));
      await emit({
        type: result.success ? "command_completed" : "command_failed",
        ...entry,
        exitCode: result.exitCode,
        ...(result.success
          ? {}
          : { error: result.stderr || result.stdout || "Unknown command failure" }),
      });

      return result;
    },
  };
}

import { redactSandboxOutput, throwIfAborted } from "@ngriffin_uk/polychat-library-sandbox";
import { quoteShellArgument } from "@ngriffin_uk/polychat-utility-core";

import { MAX_QUALITY_GATE_COMMANDS } from "../../../../config/agent";
import { assertSafeCommand, formatCommandResult, runSandboxCommand } from "../commands";
import type { SandboxExecInstance } from "../commands";
import { withSandboxEnvironment } from "../sandbox-environment-runtime";
import type { ExecutedCommand } from "./command-runner";

const VALIDATION_COMMAND_PATTERN =
  /\b(test|tests|lint|typecheck|type-check|check|verify|validate|build|clippy|fmt)\b/i;
const MUTATION_COMMAND_PATTERN =
  /\b(git\s+(add|commit|push|checkout|switch|merge|rebase|reset)|npm\s+install|pnpm\s+install|yarn\s+install|bun\s+install|cargo\s+add|go\s+mod)\b/i;

const COMMAND_NOT_FOUND_EXIT_CODES = new Set([126, 127]);
const MISSING_SCRIPT_PATTERN = /missing script|command ".+" not found/i;

export interface QualityGateCommand {
  command: string;
  cwd: string;
}

export interface QualityGateResult {
  passed: boolean;
  checks: Array<{ command: string; passed: boolean; exitCode: number; output: string }>;
  summary: string;
}

function isValidationCommand(command: string): boolean {
  return VALIDATION_COMMAND_PATTERN.test(command);
}

function isMutationCommand(command: string): boolean {
  return MUTATION_COMMAND_PATTERN.test(command);
}

function toCheckOutput(stdout: string, stderr: string): string {
  return [stdout.trim(), stderr.trim()].filter(Boolean).join("\n");
}

function couldNotStart({ result }: ExecutedCommand): boolean {
  return (
    COMMAND_NOT_FOUND_EXIT_CODES.has(result.exitCode) ||
    (!result.success && MISSING_SCRIPT_PATTERN.test(`${result.stdout}\n${result.stderr}`))
  );
}

function isSafeValidation(command: string): boolean {
  if (!isValidationCommand(command) || isMutationCommand(command)) {
    return false;
  }

  try {
    assertSafeCommand(command);

    return true;
  } catch {
    return false;
  }
}

export function selectQualityGateCommands(
  executed: readonly ExecutedCommand[],
): QualityGateCommand[] {
  const selected = new Map<string, QualityGateCommand>();

  for (const entry of executed) {
    const key = `${entry.cwd}\n${entry.command}`;

    selected.delete(key);

    if (isSafeValidation(entry.command) && !couldNotStart(entry)) {
      selected.set(key, { command: entry.command, cwd: entry.cwd });
    }
  }

  return [...selected.values()].slice(-MAX_QUALITY_GATE_COMMANDS);
}

export async function runQualityGate(params: {
  sandbox: SandboxExecInstance;
  commands: readonly QualityGateCommand[];
  executionLogs: string[];
  abortSignal?: AbortSignal;
  checkpoint?: (abortMessage: string) => Promise<void>;
  environmentVariables?: Record<string, string>;
  environmentVariableNames?: readonly string[];
  emit: (event: {
    type: string;
    command?: string;
    commandIndex?: number;
    commandTotal?: number;
    exitCode?: number;
    error?: string;
    message?: string;
    stream?: "stdout" | "stderr";
    output?: string;
  }) => Promise<void>;
}): Promise<QualityGateResult> {
  const { sandbox, commands, executionLogs, emit, abortSignal, checkpoint } = params;

  const guardExecution = async (abortMessage: string) => {
    if (checkpoint) {
      await checkpoint(abortMessage);

      return;
    }

    throwIfAborted(abortSignal, abortMessage);
  };

  await guardExecution("Sandbox run cancelled before quality gate");

  if (commands.length === 0) {
    await emit({
      type: "quality_gate_skipped",
      message: "The agent ran no validation commands",
    });

    return {
      passed: true,
      checks: [],
      summary: "Quality gate skipped because the agent ran no validation commands.",
    };
  }

  await emit({
    type: "quality_gate_started",
    commandTotal: commands.length,
    message: "Running quality gate checks",
  });

  const checks: QualityGateResult["checks"] = [];
  const redactionSecrets = Object.values(params.environmentVariables ?? {});

  for (const [index, { command, cwd }] of commands.entries()) {
    await guardExecution("Sandbox run cancelled during quality gate checks");

    await emit({
      type: "quality_gate_check_started",
      command,
      commandIndex: index + 1,
      commandTotal: commands.length,
    });

    const result = await runSandboxCommand(
      sandbox,
      `cd ${quoteShellArgument(cwd)} && ${withSandboxEnvironment(command, params.environmentVariables, params.environmentVariableNames ?? [])}`,
      {
        abortSignal,
        redactionSecrets: redactionSecrets,
        onOutput: async (output) => {
          await emit({
            type: "quality_gate_output",
            command,
            commandIndex: index + 1,
            commandTotal: commands.length,
            stream: output.stream,
            output: redactSandboxOutput(output.data, redactionSecrets),
          });
        },
      },
    );

    await guardExecution("Sandbox run cancelled during quality gate checks");
    const safeResult = {
      ...result,
      stdout: redactSandboxOutput(result.stdout, redactionSecrets),
      stderr: redactSandboxOutput(result.stderr, redactionSecrets),
    };

    executionLogs.push(formatCommandResult(`[quality-gate] ${command}`, safeResult));

    const check = {
      command,
      passed: safeResult.success,
      exitCode: safeResult.exitCode,
      output: toCheckOutput(safeResult.stdout, safeResult.stderr),
    };

    checks.push(check);

    if (safeResult.success) {
      await emit({
        type: "quality_gate_check_passed",
        command,
        commandIndex: index + 1,
        commandTotal: commands.length,
        exitCode: safeResult.exitCode,
      });
      continue;
    }

    const failureMessage = safeResult.stderr || safeResult.stdout || "Validation command failed";

    await emit({
      type: "quality_gate_check_failed",
      command,
      commandIndex: index + 1,
      commandTotal: commands.length,
      exitCode: safeResult.exitCode,
      error: failureMessage,
    });
  }

  const failedChecks = checks.filter((check) => !check.passed);
  const passed = failedChecks.length === 0;
  const summary = passed
    ? `Quality gate passed (${checks.length}/${checks.length} checks passed).`
    : `Quality gate failed (${checks.length - failedChecks.length}/${checks.length} checks passed).`;

  await emit({
    type: "quality_gate_completed",
    message: summary,
  });

  return {
    passed,
    checks,
    summary,
  };
}

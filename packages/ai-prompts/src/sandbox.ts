import { renderPrompt } from "./prompts.js";

export interface SandboxAgentSystemPromptOptions {
  repoTargetDir: string;
  readOnly: boolean;
  repositoryInstructions?: string;
}

export function buildSandboxAgentSystemPrompt(options: SandboxAgentSystemPromptOptions): string {
  return renderPrompt("sandbox/agent-system", {
    repoTargetDir: options.repoTargetDir,
    readOnly: options.readOnly,
    repositoryInstructions: options.repositoryInstructions,
  });
}

export interface SandboxKickoffPromptOptions {
  repoName: string;
  taskType: string;
  task: string;
}

export function buildSandboxKickoffPrompt(options: SandboxKickoffPromptOptions): string {
  return renderPrompt("sandbox/kickoff", {
    repoName: options.repoName,
    taskType: options.taskType,
    task: options.task,
  });
}

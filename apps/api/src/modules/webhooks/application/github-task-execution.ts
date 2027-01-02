import type { SandboxWebhookCommand } from "@ngriffin_uk/polychat-schemas";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { isPlainObject } from "@ngriffin_uk/polychat-utility-server/objects";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import {
  defaultShouldCommitForSandboxCommand,
  defaultTaskForSandboxCommand,
  getSandboxFunctionName,
} from "~/infrastructure/github/command";
import {
  formatSandboxResultComment,
  postCommentToIssueOrPullRequest,
} from "~/infrastructure/github/comments";
import { getGitHubAppInstallationToken } from "~/infrastructure/github/installation-token";
import { runFunctionWithOutput } from "~/modules/outputs/application/run-with-output";
import type { IEnv, IRequest, IUser } from "~/types";

interface GitHubConnectionCredentials {
  appId: string;
  privateKey: string;
  installationId: number;
}

export interface SandboxExecutionResult {
  success: boolean;
  summary?: string;
  diff?: string;
  error?: string;
  responseId?: string;
}

function buildRequest(params: { env: IEnv; user: IUser; context: ServiceContext }): IRequest {
  return {
    app_url: params.env.APP_BASE_URL || "https://polychat.app",
    env: params.env,
    user: params.user,
    context: params.context,
    request: {
      completion_id: generateId(),
      input: "dynamic-app-execution",
      date: new Date().toISOString(),
      platform: "tool-run",
    },
  };
}

export async function executeWebhookSandboxCommand(params: {
  command: SandboxWebhookCommand;
  repo: string;
  task: string;
  installationId: number;
  shouldCommit?: boolean;
  env: IEnv;
  context: ServiceContext;
  user: IUser;
}): Promise<SandboxExecutionResult> {
  const { command, repo, task, installationId, shouldCommit, env, context, user } = params;

  const functionName = getSandboxFunctionName(command);
  const finalTask = task.trim() || defaultTaskForSandboxCommand(command);
  const finalShouldCommit = shouldCommit ?? defaultShouldCommitForSandboxCommand(command);
  const payload: Record<string, unknown> = {
    repo,
    task: finalTask,
    installationId,
  };

  if (command === "implement" || command === "fix") {
    payload.shouldCommit = finalShouldCommit;
  }

  try {
    const execution = await runFunctionWithOutput(functionName, payload, {
      ...buildRequest({ env, context, user }),
    });

    const responseId =
      typeof execution.response_id === "string" ? execution.response_id : undefined;
    const resultRecord = isPlainObject(execution.data?.result) ? execution.data.result : {};

    return {
      success: typeof resultRecord.success === "boolean" ? resultRecord.success : true,
      summary: typeof resultRecord.summary === "string" ? resultRecord.summary : undefined,
      diff: typeof resultRecord.diff === "string" ? resultRecord.diff : undefined,
      error: typeof resultRecord.error === "string" ? resultRecord.error : undefined,
      responseId,
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown sandbox execution error",
    };
  }
}

export async function postWebhookSandboxResultComment(params: {
  command: SandboxWebhookCommand;
  repo: string;
  issueNumber: number;
  result: SandboxExecutionResult;
  connection: GitHubConnectionCredentials;
  body?: string;
}): Promise<void> {
  const token = await getGitHubAppInstallationToken({
    appId: params.connection.appId,
    privateKey: params.connection.privateKey,
    installationId: params.connection.installationId,
  });

  await postCommentToIssueOrPullRequest({
    repo: params.repo,
    issueOrPrNumber: params.issueNumber,
    body:
      params.body ??
      formatSandboxResultComment({
        command: params.command,
        success: params.result.success,
        summary: params.result.summary,
        diff: params.result.diff,
        error: params.result.error,
        responseId: params.result.responseId,
      }),
    token,
  });
}

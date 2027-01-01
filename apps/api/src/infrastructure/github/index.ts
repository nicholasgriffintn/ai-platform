import type { SandboxWebhookCommand } from "@ngriffin_uk/polychat-schemas";

import {
  defaultShouldCommitForSandboxCommand,
  defaultTaskForSandboxCommand,
  extractSandboxCommand,
  getSandboxFunctionName,
} from "./command";
import { formatSandboxResultComment, postCommentToIssueOrPullRequest } from "./comments";
import { getGitHubAppInstallationToken } from "./installation-token";
import { validateGitHubWebhookSignature } from "./signature";

export {
  defaultShouldCommitForSandboxCommand,
  defaultTaskForSandboxCommand,
  extractSandboxCommand,
  getGitHubAppInstallationToken,
  getSandboxFunctionName,
};

export function validateSignature(
  payload: string,
  signature: string | undefined,
  secret: string,
): boolean {
  return validateGitHubWebhookSignature({
    payload,
    signature,
    secret,
  });
}

export async function postCommentToIssue(
  repo: string,
  issue: number,
  body: string,
  token: string,
): Promise<void> {
  await postCommentToIssueOrPullRequest({
    repo,
    issueOrPrNumber: issue,
    body,
    token,
  });
}

export function formatResultComment(params: {
  command?: SandboxWebhookCommand;
  success: boolean;
  summary?: string;
  diff?: string;
  error?: string;
  responseId?: string;
}): string {
  return formatSandboxResultComment(params);
}

import {
  agentPullRequestSchema,
  type AgentPullRequest,
  type AgentPullRequestRequest,
} from "@ngriffin_uk/polychat-schemas";

import { requestApi } from "./openapi-client.js";

export async function openBranchPullRequest(
  request: AgentPullRequestRequest,
): Promise<AgentPullRequest> {
  return agentPullRequestSchema.parse(
    await requestApi("post", "/connections/github/pull_requests", {
      body: request,
      timeoutMs: null,
    }),
  );
}

import { sandboxRepoSchema, gitCommitShaSchema } from "@ngriffin_uk/polychat-schemas";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";
import z from "zod/v4";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import { validateGitHubWebhookSignature } from "~/infrastructure/github/signature";
import {
  getGitHubAppConnectionForInstallation,
  resolveGitHubInstallationOwner,
} from "~/modules/github/application/connections";
import {
  recordPullRequestCheck,
  recordPullRequestReview,
} from "~/modules/project-tasks/application/pull-request-feedback";
import { enqueueProjectReviewIntake } from "~/modules/project-tasks/application/review-intake";

import { processGithubComment } from "./github-comment-intake";
import {
  isGitHubCheckEvent,
  readGitHubChangesRequested,
  readGitHubCheckResult,
} from "./github-pull-request-events";

const installationSchema = z.object({
  installation: z.object({ id: z.number().int().positive() }),
});
const sha = gitCommitShaSchema;
const prEventSchema = installationSchema.extend({
  action: z.string(),
  repository: z.object({
    id: z.number().int().positive(),
    full_name: sandboxRepoSchema.transform((value) => value.toLowerCase()),
  }),
  pull_request: z.object({
    number: z.number().int().positive(),
    draft: z.boolean(),
    state: z.string(),
    base: z.object({ sha }),
    head: z.object({ sha }),
  }),
});

interface WebhookResult {
  status: 200 | 400 | 401 | 503;
  body: Record<string, unknown>;
}

export async function handleGithubWebhook(params: {
  context: ServiceContext;
  payload: string;
  signature?: string;
  eventType?: string;
}): Promise<WebhookResult> {
  const raw = safeParseJson<unknown>(params.payload);
  const parsed = installationSchema.safeParse(raw);

  if (!parsed.success) {
    return { status: 400, body: { error: "Invalid payload or installation context" } };
  }

  const connection = await getGitHubAppConnectionForInstallation(
    params.context,
    parsed.data.installation.id,
  ).catch(() => null);

  if (!connection) {
    return { status: 401, body: { error: "GitHub App connection not found" } };
  }

  if (!connection.webhookSecret) {
    return { status: 503, body: { error: "GitHub webhook secret not configured" } };
  }

  if (
    !validateGitHubWebhookSignature({
      payload: params.payload,
      signature: params.signature,
      secret: connection.webhookSecret,
    })
  ) {
    return { status: 401, body: { error: "Invalid signature" } };
  }

  if (isGitHubCheckEvent(params.eventType)) {
    const result = readGitHubCheckResult(params.eventType, raw);
    const owner = result
      ? await resolveGitHubInstallationOwner(
          params.context,
          parsed.data.installation.id,
          result.repository,
        )
      : null;

    return {
      status: 200,
      body: {
        tasks: result && owner ? await recordPullRequestCheck(params.context, result, owner) : 0,
      },
    };
  }

  if (params.eventType === "pull_request_review") {
    const review = readGitHubChangesRequested(raw);
    const owner = review
      ? await resolveGitHubInstallationOwner(
          params.context,
          parsed.data.installation.id,
          review.repository,
        )
      : null;

    return {
      status: 200,
      body: {
        tasks: review && owner ? await recordPullRequestReview(params.context, review, owner) : 0,
      },
    };
  }

  if (params.eventType === "issue_comment") {
    return { status: 200, body: await processGithubComment(params.context, raw) };
  }

  if (params.eventType === "pull_request") {
    const event = prEventSchema.safeParse(raw);

    if (!event.success) {
      return { status: 400, body: { error: "Invalid PR event" } };
    }

    const data = event.data;

    if (
      ["opened", "synchronize", "reopened", "ready_for_review"].includes(data.action) &&
      !data.pull_request.draft &&
      data.pull_request.state === "open"
    ) {
      await enqueueProjectReviewIntake(params.context, {
        provider: "github",
        accountId: String(data.installation.id),
        repository: data.repository.full_name,
        repositoryId: String(data.repository.id),
        pullRequestNumber: data.pull_request.number,
        baseSha: data.pull_request.base.sha,
        headSha: data.pull_request.head.sha,
      });
    }
  }

  return { status: 200, body: { success: true } };
}

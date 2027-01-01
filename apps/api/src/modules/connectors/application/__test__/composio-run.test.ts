import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  claimForExecution: vi.fn(),
  markCleanupPending: vi.fn(),
  deleteRecord: vi.fn(),
  createComposioToolSession: vi.fn(),
  searchComposioSessionTools: vi.fn(),
  deleteComposioToolSession: vi.fn(),
  executeComposioSessionTool: vi.fn(),
  listComposioConnectedAccounts: vi.fn(),
  createActivity: vi.fn(),
  getSelectedRecipeConnectorAccountId: vi.fn(),
  ensureRecipeConnectorAccountReference: vi.fn(),
  assertComposioFileBridgeAvailable: vi.fn(),
  createComposioMountFileClient: vi.fn(() => ({ name: "mount-client" })),
  resolveComposioFileReferences: vi.fn(),
  importComposioOperationFileResults: vi.fn(),
}));

vi.mock("../accounts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../accounts")>()),
  getSelectedRecipeConnectorAccountId: mocks.getSelectedRecipeConnectorAccountId,
  ensureRecipeConnectorAccountReference: mocks.ensureRecipeConnectorAccountReference,
}));

vi.mock("@ngriffin_uk/polychat-ai-integrations", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@ngriffin_uk/polychat-ai-integrations")>()),
  createComposioToolSession: mocks.createComposioToolSession,
  searchComposioSessionTools: mocks.searchComposioSessionTools,
  deleteComposioToolSession: mocks.deleteComposioToolSession,
  executeComposioSessionTool: mocks.executeComposioSessionTool,
  listComposioConnectedAccounts: mocks.listComposioConnectedAccounts,
}));

vi.mock("../composio-files", () => ({
  assertComposioFileBridgeAvailable: mocks.assertComposioFileBridgeAvailable,
  createComposioMountFileClient: mocks.createComposioMountFileClient,
  resolveComposioFileReferences: mocks.resolveComposioFileReferences,
  importComposioOperationFileResults: mocks.importComposioOperationFileResults,
}));

import { getConnectorProviderConfig } from "@ngriffin_uk/polychat-ai-integrations";

import { fakeRepositories } from "~/infrastructure/database/__test__/fake-repositories";
import { ActivityRepository } from "~/modules/activity/infrastructure/ActivityRepository";
import { ComposioConnectorSessionRepository } from "~/modules/connectors/infrastructure/ComposioConnectorSessionRepository";

import { executeComposioRunTool, resolveComposioRunAccount } from "../composio-run";

const account = {
  id: "ca_gmail",
  userId: "polychat:test:user:42",
  toolkitSlug: "gmail",
  authConfigId: "ac_uRCWNPtnTpEw",
  status: "ACTIVE",
  createdAt: "2026-08-12T10:00:00.000Z",
  updatedAt: "2026-08-12T11:00:00.000Z",
  isDisabled: false,
};

const session = {
  id: "ccs_opaque",
  remoteSessionId: "trs_remote",
  kind: "tool" as const,
  userId: 42,
  provider: "gmail",
  toolkitSlug: "gmail",
  authConfigId: "ac_uRCWNPtnTpEw",
  connectedAccountId: "ca_gmail",
  allowedOperationIds: ["GMAIL_FETCH_EMAILS"],
  runId: "connector_run_1",
  completionId: "completion-1",
  recipeId: "gmail-recipe",
  installationId: null,
  state: "active" as const,
  createdAt: "2026-08-13T00:00:00.000Z",
  expiresAt: "2026-08-13T00:30:00.000Z",
  claimedAt: null,
  cleanupAttempts: 0,
  cleanupAfter: null,
};

const testEnv = {};

function context() {
  return {
    env: testEnv,
    connectorRunId: "connector_run_1",
    requestCache: new Map(),
    repositories: fakeRepositories([
      [
        ComposioConnectorSessionRepository,
        {
          create: mocks.create,
          claimForExecution: mocks.claimForExecution,
          markCleanupPending: mocks.markCleanupPending,
          delete: mocks.deleteRecord,
        },
      ],
      [ActivityRepository, { createActivity: mocks.createActivity }],
    ]),
  } as never;
}

function gmailProvider() {
  const provider = getConnectorProviderConfig("gmail");

  if (!provider) {
    throw new Error("Gmail is not configured");
  }

  return provider;
}

describe("Composio connector run lifecycle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.create.mockResolvedValue(session);
    mocks.claimForExecution.mockResolvedValue({ ...session, state: "claimed" });
    mocks.createComposioToolSession.mockResolvedValue("trs_remote");
    mocks.searchComposioSessionTools.mockResolvedValue({
      sessionId: "trs_remote",
      tools: [{ slug: "GMAIL_FETCH_EMAILS" }],
    });
    mocks.deleteComposioToolSession.mockResolvedValue(undefined);
    mocks.listComposioConnectedAccounts.mockResolvedValue([account]);
    mocks.executeComposioSessionTool.mockResolvedValue({
      data: { messages: [] },
      logId: "log_1",
    });
    mocks.createActivity.mockResolvedValue({});
    mocks.getSelectedRecipeConnectorAccountId.mockResolvedValue(undefined);
    mocks.ensureRecipeConnectorAccountReference.mockResolvedValue({ id: "connection-ref" });
    mocks.resolveComposioFileReferences.mockImplementation(({ value }) => Promise.resolve(value));
    mocks.importComposioOperationFileResults.mockImplementation(({ value }) =>
      Promise.resolve(value),
    );
  });

  it("records failures without storing arguments and ignores telemetry persistence failure", async () => {
    const runContext = context();
    const provider = gmailProvider();

    mocks.executeComposioSessionTool.mockRejectedValueOnce(new Error("provider failed"));
    mocks.createActivity.mockRejectedValueOnce(new Error("analytics unavailable"));

    await expect(
      executeComposioRunTool({
        context: runContext,
        userId: 42,
        provider,
        operationId: "GMAIL_FETCH_EMAILS",
        arguments: { secret: "must-not-persist" },
        sessionId: "ccs_opaque",
        scope: {
          conversationId: "completion-1",
          completionId: "completion-1",
          recipeId: "gmail-recipe",
        },
      }),
    ).rejects.toThrow("provider failed");
    const activityInput = mocks.createActivity.mock.calls[0]?.[0];

    expect(activityInput).toMatchObject({ status: "failed" });
    expect(JSON.stringify(activityInput)).not.toContain("must-not-persist");
    expect(JSON.stringify(activityInput)).not.toContain("trs_remote");
  });

  it("does not substitute another account for an unattended installation", async () => {
    const runContext = context();
    const provider = gmailProvider();

    mocks.getSelectedRecipeConnectorAccountId.mockResolvedValueOnce("ca_disconnected");

    await expect(
      resolveComposioRunAccount({
        context: runContext,
        userId: 42,
        provider,
        operationId: "GMAIL_FETCH_EMAILS",
        requireSelectedAccount: true,
        scope: {
          conversationId: "completion-1",
          completionId: "completion-1",
          installationId: "installation-1",
        },
      }),
    ).rejects.toMatchObject({
      message: "The selected connector account is not connected",
      statusCode: 403,
    });
  });
});

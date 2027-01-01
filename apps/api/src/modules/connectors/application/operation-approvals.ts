import { connectorOperationRequiresApprovalAsync } from "@ngriffin_uk/polychat-ai-integrations";
import { ownsResource } from "@ngriffin_uk/polychat-library-policy";
import type { RecipeConnectorProvider } from "@ngriffin_uk/polychat-schemas";
import { canonicalJson, isDeadlinePassed } from "@ngriffin_uk/polychat-utility-core";
import { sha256Hex } from "@ngriffin_uk/polychat-utility-server/crypto";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import type { ServiceContext } from "~/infrastructure/context/serviceContext";
import type { ConnectorOperationApprovalRecord } from "~/modules/connectors/infrastructure/ConnectorOperationApprovalRepository";
import { ConnectorOperationApprovalRepository } from "~/modules/connectors/infrastructure/ConnectorOperationApprovalRepository";
import { ConversationRunRepository } from "~/modules/conversations/infrastructure/ConversationRunRepository";
import { publishConnectorApprovalChanged } from "~/modules/sync/application/conversation-events";

import type { ConnectorRunScope } from "./connector-run-scope";

const APPROVAL_TTL_MS = 10 * 60 * 1000;

export interface ConnectorOperationApprovalDecision {
  required: boolean;
  approved: boolean;
  connectedAccountId?: string;
  authorityRevision?: number;
  arguments?: Record<string, unknown>;
  approval?: ConnectorOperationApprovalRecord;
}

export interface ConnectorOperationApprovalView {
  id: string;
  state: "approved" | "rejected";
  expiresAt: string;
  resolvedAt: string | null;
  consumedAt: string | null;
}

export interface ConnectorOperationApprovalStatusView {
  id: string;
  runId: string;
  completionId: string;
  provider: string;
  operation: string;
  state: "pending" | "approved" | "rejected" | "consumed" | "expired";
  createdAt: string;
  expiresAt: string;
  resolvedAt: string | null;
  consumedAt: string | null;
}

export function toConnectorOperationApprovalStatusView(
  approval: ConnectorOperationApprovalRecord,
  now: string,
): ConnectorOperationApprovalStatusView {
  return {
    id: approval.id,
    runId: approval.runId,
    completionId: approval.completionId,
    provider: approval.provider,
    operation: approval.operation,
    state:
      (approval.state === "pending" || approval.state === "approved") &&
      isDeadlinePassed(approval.expiresAt, now)
        ? "expired"
        : approval.state,
    createdAt: approval.createdAt,
    expiresAt: approval.expiresAt,
    resolvedAt: approval.resolvedAt,
    consumedAt: approval.consumedAt,
  };
}

function toConnectorOperationApprovalView(
  approval: ConnectorOperationApprovalRecord,
): ConnectorOperationApprovalView {
  if (approval.state !== "approved" && approval.state !== "rejected") {
    throw new AssistantError(
      "Connector approval has not been resolved",
      ErrorType.AUTHORISATION_ERROR,
      403,
    );
  }

  return {
    id: approval.id,
    state: approval.state,
    expiresAt: approval.expiresAt,
    resolvedAt: approval.resolvedAt,
    consumedAt: approval.consumedAt,
  };
}

export async function getConnectorArgumentDigest(params: {
  provider: RecipeConnectorProvider;
  operation: string;
  arguments: Record<string, unknown>;
}): Promise<string> {
  return sha256Hex(canonicalJson(params));
}

export async function authoriseConnectorOperation(params: {
  context: ServiceContext;
  userId: number;
  provider: RecipeConnectorProvider;
  operation: string;
  arguments: Record<string, unknown>;
  connectedAccountId?: string;
  authorityRevision?: number;
  channel: string;
  scope: ConnectorRunScope;
  approvalId?: string;
}): Promise<ConnectorOperationApprovalDecision> {
  if (
    !(await connectorOperationRequiresApprovalAsync(
      params.context.env,
      params.provider,
      params.operation,
    ))
  ) {
    return { required: false, approved: true };
  }

  if (!params.connectedAccountId) {
    throw new AssistantError(
      "A scoped connector session is required before approving this action",
      ErrorType.AUTHORISATION_ERROR,
      403,
    );
  }

  const now = new Date().toISOString();

  if (params.approvalId) {
    if (!params.context.connectorApprovalExecutionToken) {
      throw new AssistantError(
        "Connector approval execution was not durably claimed",
        ErrorType.AUTHORISATION_ERROR,
        403,
      );
    }

    const argumentDigest = await getConnectorArgumentDigest({
      provider: params.provider,
      operation: params.operation,
      arguments: params.arguments,
    });
    const approval = await params.context.repositories
      .get(ConnectorOperationApprovalRepository)
      .consume({
        id: params.approvalId,
        userId: params.userId,
        runId: params.context.connectorRunId,
        completionId: params.scope.completionId,
        provider: params.provider,
        operation: params.operation,
        connectedAccountId: params.connectedAccountId,
        channel: params.channel,
        argumentDigest,
        authorityRevision: params.authorityRevision ?? 0,
        recipeId: params.scope.recipeId,
        installationId: params.scope.installationId,
        projectId: params.scope.projectId,
        teammateContextId: params.scope.teammateContextId,
        consumedAt: now,
        executionToken: params.context.connectorApprovalExecutionToken,
        executionLeaseExpiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      });

    if (!approval) {
      throw new AssistantError(
        "Connector approval is invalid, expired, already used, or does not match this action",
        ErrorType.AUTHORISATION_ERROR,
        403,
      );
    }

    await publishConnectorApprovalChanged(params.context, approval.completionId, approval.id);

    return {
      required: true,
      approved: true,
      connectedAccountId: params.connectedAccountId,
      approval,
      arguments: approval.arguments,
    };
  }

  const argumentDigest = await getConnectorArgumentDigest({
    provider: params.provider,
    operation: params.operation,
    arguments: params.arguments,
  });
  const run = await params.context.repositories
    .get(ConversationRunRepository)
    .getById(params.context.connectorRunId);

  if (
    !run ||
    !ownsResource(params.userId, run.initiatorUserId) ||
    run.conversationId !== params.scope.completionId ||
    run.status !== "running"
  ) {
    throw new AssistantError(
      "Connector approval requires the active originating run",
      ErrorType.AUTHORISATION_ERROR,
      403,
    );
  }

  const approval = await params.context.repositories
    .get(ConnectorOperationApprovalRepository)
    .create({
      userId: params.userId,
      runId: params.context.connectorRunId,
      runAttempt: run.attempt,
      completionId: params.scope.completionId,
      provider: params.provider,
      operation: params.operation,
      connectedAccountId: params.connectedAccountId,
      channel: params.channel,
      argumentDigest,
      arguments: params.arguments,
      authorityRevision: params.authorityRevision ?? 0,
      recipeId: params.scope.recipeId,
      installationId: params.scope.installationId,
      projectId: params.scope.projectId,
      teammateContextId: params.scope.teammateContextId,
      createdAt: now,
      expiresAt: new Date(Date.now() + APPROVAL_TTL_MS).toISOString(),
    });

  await publishConnectorApprovalChanged(params.context, approval.completionId, approval.id);

  return {
    required: true,
    approved: false,
    connectedAccountId: params.connectedAccountId,
    approval,
  };
}

export async function resolveConnectorOperationApproval(params: {
  context: ServiceContext;
  userId: number;
  approvalId: string;
  resolution: "approved" | "rejected";
}): Promise<ConnectorOperationApprovalView> {
  const resolvedAt = new Date().toISOString();
  const approval = await params.context.repositories
    .get(ConnectorOperationApprovalRepository)
    .resolve({
      id: params.approvalId,
      userId: params.userId,
      resolution: params.resolution,
      resolvedAt,
    });

  if (approval) {
    await publishConnectorApprovalChanged(params.context, approval.completionId, approval.id);

    return toConnectorOperationApprovalView(approval);
  }

  const existing = await params.context.repositories
    .get(ConnectorOperationApprovalRepository)
    .getByIdForUser(params.approvalId, params.userId);

  if (
    existing?.state === params.resolution &&
    !existing.consumedAt &&
    existing.expiresAt > resolvedAt
  ) {
    return toConnectorOperationApprovalView(existing);
  }

  throw new AssistantError("Connector approval is invalid or expired", ErrorType.NOT_FOUND, 404);
}

export async function getConnectorOperationApproval(params: {
  context: ServiceContext;
  userId: number;
  approvalId: string;
  now?: string;
}): Promise<ConnectorOperationApprovalStatusView> {
  const approval = await params.context.repositories
    .get(ConnectorOperationApprovalRepository)
    .getByIdForUser(params.approvalId, params.userId);

  if (!approval) {
    throw new AssistantError("Connector approval not found", ErrorType.NOT_FOUND, 404);
  }

  return toConnectorOperationApprovalStatusView(approval, params.now ?? new Date().toISOString());
}

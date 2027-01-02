import { sleep } from "@ngriffin_uk/polychat-utility-core";

import type {
  ApprovalClient,
  ApprovalControlState,
  ApprovalRecord,
  ApprovalWindow,
} from "./approval-types.js";
import { InteractionError } from "./errors.js";

const DEFAULT_POLL_INTERVAL_MS = 2000;

export interface ResolveApprovalParams<
  TRisk extends string,
  TTrust extends string,
  TApproval extends ApprovalRecord = ApprovalRecord,
> {
  subject: string;
  riskLevel: TRisk;
  trustLevel: TTrust;
  reason: string;
  agentStep: number;
  emit: (event: Record<string, unknown>) => Promise<void>;
  guardExecution: (abortMessage: string) => Promise<void>;
  shouldRequireApproval: (params: { riskLevel: TRisk; trustLevel: TTrust }) => boolean;
  approvalWindowForRiskLevel: (riskLevel: TRisk) => ApprovalWindow;
  approvalClient?: ApprovalClient<TApproval>;
  abortSignal?: AbortSignal;
  pollIntervalMs?: number;
  eventPrefix?: string;
}

export interface ResolveApprovalResult<TApproval extends ApprovalRecord = ApprovalRecord> {
  approved: boolean;
  rejected: boolean;
  approval?: TApproval;
  rejectedMessage?: string;
}

export async function resolveApproval<
  TRisk extends string,
  TTrust extends string,
  TApproval extends ApprovalRecord = ApprovalRecord,
>(
  params: ResolveApprovalParams<TRisk, TTrust, TApproval>,
): Promise<ResolveApprovalResult<TApproval>> {
  const {
    subject,
    riskLevel,
    trustLevel,
    reason,
    agentStep,
    emit,
    guardExecution,
    approvalClient,
    abortSignal,
    shouldRequireApproval,
    approvalWindowForRiskLevel,
    pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
    eventPrefix = "approval",
  } = params;

  if (!shouldRequireApproval({ riskLevel, trustLevel })) {
    return {
      approved: true,
      rejected: false,
    };
  }

  if (!approvalClient) {
    throw new InteractionError(
      "approval_unavailable",
      `Approval required but no approval client is configured for: ${subject}`,
      { subject },
    );
  }

  const approval = await approvalClient.requestApproval(
    subject,
    reason,
    approvalWindowForRiskLevel(riskLevel),
    abortSignal,
  );

  if (!approval) {
    throw new InteractionError(
      "approval_request_failed",
      `Failed to create approval request for: ${subject}`,
      { subject },
    );
  }

  const emitStatus = (stage: string, record: TApproval, details: Record<string, unknown> = {}) =>
    emit({
      type: `${eventPrefix}_${stage}`,
      subject,
      riskLevel,
      trustLevel,
      agentStep,
      approvalId: record.id,
      approvalStatus: record.status,
      approvalEscalatedAt: record.escalatedAt,
      approvalExpiresAt: record.expiresAt,
      ...details,
    });

  await emitStatus("requested", approval);

  let previousStatus = approval.status;

  while (true) {
    await guardExecution("Execution cancelled while waiting for approval");

    const control: ApprovalControlState | null = approvalClient.fetchControlState
      ? await approvalClient.fetchControlState(abortSignal)
      : null;

    if (control?.state === "cancelled") {
      throw new InteractionError(
        "approval_cancelled",
        control.cancellationReason || "Execution cancelled during approval wait",
        { subject, approvalId: approval.id },
      );
    }

    const latest = await approvalClient.fetchApproval(approval.id, abortSignal);

    switch (latest?.status) {
      case "approved":
      case "rejected": {
        const approved = latest.status === "approved";

        await emitStatus("resolved", latest, { approvalResolutionReason: latest.resolutionReason });

        return {
          approved,
          rejected: !approved,
          approval: latest,
          ...(approved ? {} : { rejectedMessage: latest.resolutionReason || "Approval rejected" }),
        };
      }

      case "timed_out":
        await emitStatus("timed_out", latest, {
          approvalTimedOutAt: latest.timedOutAt,
          approvalResolutionReason: latest.resolutionReason,
        });

        return {
          approved: false,
          rejected: true,
          approval: latest,
          rejectedMessage:
            latest.resolutionReason || "Approval timed out before a decision was made",
        };
      case "escalated":
        if (previousStatus !== "escalated") {
          await emitStatus("escalated", latest);
        }

        break;
      default:
        break;
    }

    previousStatus = latest?.status ?? previousStatus;
    await sleep(pollIntervalMs);
  }
}

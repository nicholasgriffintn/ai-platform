import { evaluateApprovalSla } from "@ngriffin_uk/polychat-library-interactions";
import {
  hasUnsafeShellOperators,
  sandboxCommandSchema,
  type SandboxRunControl,
  type SandboxRunInstruction,
  type SandboxRunInstructionKind,
  type SandboxServiceAction,
} from "@ngriffin_uk/polychat-schemas";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";

import { refuse, type DurableObjectRefusal } from "~/infrastructure/durable-objects/client";

import type { CoordinatorInstructionEnvelope } from "./types";

const INSTRUCTIONS_KEY = "instructions";
const INSTRUCTION_INDEX_KEY = "instruction-index";
const MAX_STORED_INSTRUCTIONS = 500;
const DEFAULT_APPROVAL_TIMEOUT_SECONDS = 120;
const DEFAULT_APPROVAL_ESCALATE_AFTER_SECONDS = 30;

export interface InstructionRequest {
  kind: SandboxRunInstructionKind;
  idempotencyKey?: string;
  content?: string;
  command?: string;
  requestId?: string;
  approvalStatus?: "approved" | "rejected";
  serviceName?: string;
  serviceAction?: SandboxServiceAction;
  timeoutSeconds?: number;
  escalateAfterSeconds?: number;
  createdByUserId?: number;
}

export type InstructionResult =
  | { ok: true; instruction: SandboxRunInstruction; replayed: boolean }
  | DurableObjectRefusal;

type InstructionFields = Partial<SandboxRunInstruction>;

function openApprovalStatus({
  approvalStatus = "pending",
}: SandboxRunInstruction): "pending" | "escalated" | null {
  return approvalStatus === "pending" || approvalStatus === "escalated" ? approvalStatus : null;
}

function addSecondsIso(isoTimestamp: string, seconds: number): string {
  return new Date(Date.parse(isoTimestamp) + seconds * 1000).toISOString();
}

function isReplay(instruction: SandboxRunInstruction, request: InstructionRequest): boolean {
  return (
    instruction.kind === request.kind &&
    instruction.content === (request.content?.trim() || undefined) &&
    instruction.command === (request.command?.trim() || undefined) &&
    instruction.requestId === (request.requestId?.trim() || undefined) &&
    instruction.serviceName === request.serviceName &&
    instruction.serviceAction === request.serviceAction &&
    instruction.createdByUserId === request.createdByUserId &&
    (request.kind !== "approval_response" || instruction.approvalStatus === request.approvalStatus)
  );
}

function advanceApproval(entry: CoordinatorInstructionEnvelope): CoordinatorInstructionEnvelope {
  const { instruction } = entry;
  const status = instruction.kind === "approval_request" ? openApprovalStatus(instruction) : null;

  if (!status) {
    return entry;
  }

  const transition = evaluateApprovalSla(
    {
      status,
      escalationAt: instruction.escalationAt,
      expiresAt: instruction.expiresAt,
    },
    new Date(),
  );

  return transition
    ? {
        ...entry,
        instruction: {
          ...instruction,
          approvalStatus: transition.status,
          escalatedAt: instruction.escalatedAt ?? transition.escalatedAt,
          timedOutAt: instruction.timedOutAt ?? transition.timedOutAt,
          resolvedAt: instruction.resolvedAt ?? transition.resolvedAt,
          resolutionReason: instruction.resolutionReason ?? transition.resolutionReason,
        },
      }
    : entry;
}

export class RunInstructionStore {
  constructor(
    private readonly storage: DurableObjectStorage,
    private readonly onChange: (runId: string) => void,
  ) {}

  private async save(entries: CoordinatorInstructionEnvelope[]): Promise<void> {
    const retained = entries.slice(-MAX_STORED_INSTRUCTIONS);

    await this.storage.put(INSTRUCTIONS_KEY, JSON.stringify(retained));

    if (retained[0]) {
      this.onChange(retained[0].instruction.runId);
    }
  }

  async list(after = 0): Promise<CoordinatorInstructionEnvelope[]> {
    const raw = await this.storage.get<string>(INSTRUCTIONS_KEY);
    const stored = raw ? (safeParseJson<CoordinatorInstructionEnvelope[]>(raw) ?? []) : [];
    const current = stored.map(advanceApproval);

    if (current.some((entry, index) => entry !== stored[index])) {
      await this.save(current);
    }

    return current.filter((entry) => entry.index > after);
  }

  private async append(
    request: InstructionRequest,
    runId: string,
    createdAt: string,
    fields: InstructionFields,
  ): Promise<InstructionResult> {
    const index = ((await this.storage.get<number>(INSTRUCTION_INDEX_KEY)) ?? 0) + 1;
    const instruction: SandboxRunInstruction = {
      id: generateId(),
      idempotencyKey: request.idempotencyKey?.trim() || undefined,
      runId,
      kind: request.kind,
      content: request.content?.trim() || undefined,
      createdByUserId: request.createdByUserId,
      createdAt,
      ...fields,
    };

    await this.storage.put(INSTRUCTION_INDEX_KEY, index);
    await this.save([
      ...(await this.list()),
      { index, instruction, recordedAt: new Date().toISOString() },
    ]);

    return { ok: true, instruction, replayed: false };
  }

  private async resolveApproval(
    request: InstructionRequest,
    resolvedAt: string,
  ): Promise<DurableObjectRefusal | InstructionFields> {
    const requestId = request.requestId?.trim();
    const { approvalStatus } = request;

    if (!requestId || !approvalStatus) {
      return refuse(400, "requestId and approvalStatus are required");
    }

    const entries = await this.list();
    const pending = entries.find(
      ({ instruction }) => instruction.kind === "approval_request" && instruction.id === requestId,
    );

    if (!pending) {
      return refuse(404, "Approval request not found");
    }

    if (!openApprovalStatus(pending.instruction)) {
      return refuse(409, "Approval request already resolved");
    }

    await this.save(
      entries.map((entry) =>
        entry === pending
          ? {
              ...entry,
              instruction: {
                ...entry.instruction,
                approvalStatus,
                resolvedAt,
                resolutionReason: request.content?.trim() || entry.instruction.resolutionReason,
              },
            }
          : entry,
      ),
    );

    return { requestId, approvalStatus };
  }

  private async resolveFields(
    request: InstructionRequest,
    now: string,
  ): Promise<DurableObjectRefusal | InstructionFields> {
    switch (request.kind) {
      case "message":
        return request.content?.trim()
          ? {}
          : refuse(400, "content is required for message instructions");
      case "continue":
        return {};
      case "service_action":
        return request.serviceName && request.serviceAction
          ? { serviceName: request.serviceName, serviceAction: request.serviceAction }
          : refuse(400, "serviceName and serviceAction are required for service controls");
      case "run_command": {
        const command = sandboxCommandSchema.safeParse(request.command);

        if (!command.success) {
          return refuse(400, command.error.message);
        }

        return hasUnsafeShellOperators(command.data)
          ? refuse(400, "Background commands are not allowed")
          : { command: command.data };
      }

      case "approval_request": {
        const command = request.command?.trim();

        if (!command) {
          return refuse(400, "command is required");
        }

        const timeoutSeconds = request.timeoutSeconds ?? DEFAULT_APPROVAL_TIMEOUT_SECONDS;
        const escalateAfterSeconds = Math.min(
          request.escalateAfterSeconds ?? DEFAULT_APPROVAL_ESCALATE_AFTER_SECONDS,
          Math.max(1, timeoutSeconds - 1),
        );

        return {
          command,
          approvalStatus: "pending",
          timeoutSeconds,
          escalateAfterSeconds,
          expiresAt: addSecondsIso(now, timeoutSeconds),
          escalationAt: addSecondsIso(now, escalateAfterSeconds),
        };
      }

      case "approval_response":
        return this.resolveApproval(request, now);
    }
  }

  async submit(
    request: InstructionRequest,
    control: SandboxRunControl | null,
  ): Promise<InstructionResult> {
    const idempotencyKey = request.idempotencyKey?.trim();
    const existing = idempotencyKey
      ? (await this.list()).find(({ instruction }) => instruction.idempotencyKey === idempotencyKey)
      : undefined;

    if (existing) {
      return isReplay(existing.instruction, request)
        ? { ok: true, instruction: existing.instruction, replayed: true }
        : refuse(409, "Idempotency key was already used for another instruction");
    }

    if (control?.state === "cancelled") {
      return refuse(409, "Run no longer accepts instructions");
    }

    if (control?.state === "inspection" && request.kind !== "run_command") {
      return refuse(409, "Only one-shot runner commands are accepted during inspection");
    }

    const now = new Date().toISOString();
    const fields = await this.resolveFields(request, now);

    return "ok" in fields ? fields : this.append(request, control?.runId ?? "unknown", now, fields);
  }
}

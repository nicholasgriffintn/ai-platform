import type {
  AgentHarnessEventRecord,
  MachineCapacity,
  MachineRunClaim,
  MachineRunDecision,
  MachineRunEvents,
  MachineRunRequest,
  MachineRunSnapshot,
  MachineRunUpdate,
} from "@ngriffin_uk/polychat-schemas";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { Agent } from "agents";

import { refuse, type DurableObjectRefusal } from "~/infrastructure/durable-objects/client";
import { availableRunSlots, isOpenRun, isWorkingRun } from "~/modules/machines/domain/run-capacity";
import {
  appendRunRecords,
  isAgentRunRequest,
  MAX_MACHINE_RUN_RECORDS,
  recordsAfter,
  settlementEvent,
} from "~/modules/machines/domain/run-events";
import type { IEnv } from "~/types";

interface StoredRun {
  request: MachineRunRequest;
  snapshot: MachineRunSnapshot;
  token?: string;
  sequence: number;
  expiresAt: number;
  updatedAt: number;
  records?: AgentHarnessEventRecord[];
  decisions?: MachineRunDecision[];
  awaiting?: string[];
}

export type MachineRunResult<T> = { ok: true; value: T } | DurableObjectRefusal;

export interface MachineRunCoordinatorRpc {
  readCapacity(): Promise<MachineCapacity>;
  claimRun(): Promise<MachineRunClaim>;
  createRun(request: MachineRunRequest): Promise<MachineRunResult<MachineRunSnapshot>>;
  updateRun(update: MachineRunUpdate): Promise<MachineRunResult<MachineRunSnapshot>>;
  readRun(id: string): Promise<MachineRunResult<MachineRunSnapshot>>;
  cancelRun(id: string): Promise<void>;
  readConversationEvents(
    conversationId: string,
    after: number,
  ): Promise<MachineRunResult<MachineRunEvents>>;
  decideApproval(conversationId: string, decision: MachineRunDecision): Promise<void>;
  stopConversation(conversationId: string): Promise<void>;
}

const RETENTION_MS = 10 * 60_000;
const CONNECTION_TIMEOUT_MS = 30_000;
const MAX_STORED_RUNS = 20;
const MAX_RESPONSE_CHARS = 1_000_000;

function settle(run: StoredRun): void {
  const event = isAgentRunRequest(run.request)
    ? settlementEvent(run.snapshot.id, run.snapshot)
    : null;

  if (event) {
    run.records = appendRunRecords(run.records ?? [], [event]);
  }
}

export class MachineRunCoordinator extends Agent<IEnv> implements MachineRunCoordinatorRpc {
  private async loadRuns(): Promise<Map<string, StoredRun>> {
    const now = Date.now();
    const stored = await this.ctx.storage.list<StoredRun>({ prefix: "run:" });
    const runs = new Map<string, StoredRun>();

    for (const [key, run] of stored) {
      if (run.expiresAt <= now) {
        await this.ctx.storage.delete(key);
        continue;
      }

      if (isOpenRun(run) && now - run.updatedAt > CONNECTION_TIMEOUT_MS) {
        run.snapshot.state = "failed";
        run.snapshot.error =
          "The desktop stopped responding. Open Polychat on that machine and try again.";
        settle(run);
        await this.saveRun(run);
      }

      runs.set(run.snapshot.id, run);
    }

    return runs;
  }

  private async saveRun(run: StoredRun): Promise<void> {
    await this.ctx.storage.put(`run:${run.snapshot.id}`, run);
  }

  private async cancelOpenRun(run: StoredRun | undefined): Promise<void> {
    if (run && isOpenRun(run)) {
      run.snapshot.state = "cancelled";
      settle(run);
      await this.saveRun(run);
    }
  }

  private async conversationRun(
    runs: Map<string, StoredRun>,
    conversationId: string,
  ): Promise<StoredRun | undefined> {
    const runId = await this.ctx.storage.get<string>(`conversation:${conversationId}`);

    return runId ? runs.get(runId) : undefined;
  }

  async readCapacity(): Promise<MachineCapacity> {
    const runs = [...(await this.loadRuns()).values()];

    return { active: runs.filter(isWorkingRun).length, available: availableRunSlots(runs) };
  }

  async claimRun(): Promise<MachineRunClaim> {
    const runs = await this.loadRuns();
    const now = Date.now();

    await this.ctx.storage.put("connectedAt", now);

    const run = [...runs.values()].find(({ snapshot }) => snapshot.state === "pending");

    if (!run) {
      return null;
    }

    const token = generateId();

    run.token = token;
    run.snapshot.state = "running";
    run.updatedAt = now;
    await this.saveRun(run);

    return { request: run.request, token };
  }

  async createRun(request: MachineRunRequest): Promise<MachineRunResult<MachineRunSnapshot>> {
    const runs = await this.loadRuns();
    const now = Date.now();
    const existing = runs.get(request.id);

    if (existing) {
      return JSON.stringify(existing.request) === JSON.stringify(request)
        ? { ok: true, value: existing.snapshot }
        : refuse(409, "Run identifier already used");
    }

    const connectedAt = await this.ctx.storage.get<number>("connectedAt");

    if (!connectedAt || now - connectedAt > CONNECTION_TIMEOUT_MS) {
      return refuse(409, "The desktop is not connected for model execution.");
    }

    if (isAgentRunRequest(request)) {
      await this.cancelOpenRun(await this.conversationRun(runs, request.conversationId));
    }

    if (availableRunSlots(runs.values()) === 0) {
      return refuse(409, "This desktop is busy with other jobs. Try again when one finishes.");
    }

    if (runs.size >= MAX_STORED_RUNS) {
      const oldest = [...runs.values()]
        .filter((run) => !isOpenRun(run))
        .sort((left, right) => left.expiresAt - right.expiresAt)[0];

      if (oldest) {
        await this.ctx.storage.delete(`run:${oldest.snapshot.id}`);
      }
    }

    const run: StoredRun = {
      request,
      snapshot: { id: request.id, state: "pending", text: "", decisions: [] },
      sequence: -1,
      expiresAt: now + RETENTION_MS,
      updatedAt: now,
      records: [],
      decisions: [],
    };

    await this.saveRun(run);

    if (isAgentRunRequest(request)) {
      await this.ctx.storage.put(`conversation:${request.conversationId}`, request.id);
    }

    await this.ctx.storage.setAlarm(now + RETENTION_MS);

    return { ok: true, value: run.snapshot };
  }

  async updateRun(update: MachineRunUpdate): Promise<MachineRunResult<MachineRunSnapshot>> {
    const run = (await this.loadRuns()).get(update.id);
    const now = Date.now();

    if (!run || !run.token || run.token !== update.token) {
      return refuse(404, "Run unavailable");
    }

    if (run.snapshot.state !== "running" || update.sequence <= run.sequence) {
      return { ok: true, value: run.snapshot };
    }

    if (update.sequence !== run.sequence + 1) {
      return refuse(409, "Out-of-order model output");
    }

    const records = appendRunRecords(run.records ?? [], update.events);

    if (
      run.snapshot.text.length + update.text.length > MAX_RESPONSE_CHARS ||
      records.length > MAX_MACHINE_RUN_RECORDS
    ) {
      run.snapshot.state = "failed";
      run.snapshot.error = "The model exceeded the response limit.";
    } else {
      run.snapshot.text += update.text;
      run.records = records;
      run.awaiting = [
        ...(run.awaiting ?? []),
        ...update.events.flatMap((event) =>
          event.type === "approval-requested" ? [event.approvalId] : [],
        ),
      ];
      run.snapshot.state = update.state;
      run.snapshot.error = update.error;
    }

    if (run.snapshot.state !== "running") {
      settle(run);
    }

    const decisions = run.decisions ?? [];

    run.decisions = [];
    run.sequence = update.sequence;
    run.updatedAt = now;
    run.expiresAt = now + RETENTION_MS;
    await this.ctx.storage.put("connectedAt", now);
    await this.saveRun(run);

    return { ok: true, value: { ...run.snapshot, decisions } };
  }

  async readRun(id: string): Promise<MachineRunResult<MachineRunSnapshot>> {
    const run = (await this.loadRuns()).get(id);

    return run ? { ok: true, value: run.snapshot } : refuse(404, "Run unavailable or expired");
  }

  async cancelRun(id: string): Promise<void> {
    await this.cancelOpenRun((await this.loadRuns()).get(id));
  }

  async readConversationEvents(
    conversationId: string,
    after: number,
  ): Promise<MachineRunResult<MachineRunEvents>> {
    const run = await this.conversationRun(await this.loadRuns(), conversationId);

    return run
      ? {
          ok: true,
          value: {
            id: run.snapshot.id,
            state: run.snapshot.state,
            records: recordsAfter(run.records ?? [], after),
          },
        }
      : refuse(404, "No agent run for this conversation");
  }

  async decideApproval(conversationId: string, decision: MachineRunDecision): Promise<void> {
    const run = await this.conversationRun(await this.loadRuns(), conversationId);

    if (!run || !isOpenRun(run)) {
      return;
    }

    run.decisions = [...(run.decisions ?? []), decision];
    run.awaiting = (run.awaiting ?? []).filter((id) => id !== decision.approvalId);
    run.expiresAt = Date.now() + RETENTION_MS;
    await this.saveRun(run);
  }

  async stopConversation(conversationId: string): Promise<void> {
    await this.cancelOpenRun(await this.conversationRun(await this.loadRuns(), conversationId));
  }

  override async alarm(): Promise<void> {
    const runs = await this.ctx.storage.list<StoredRun>({ prefix: "run:" });
    let next = Infinity;

    for (const [key, run] of runs) {
      if (run.expiresAt <= Date.now()) {
        await this.ctx.storage.delete(key);
      } else {
        next = Math.min(next, run.expiresAt);
      }
    }

    if (Number.isFinite(next)) {
      await this.ctx.storage.setAlarm(next);
    }
  }
}

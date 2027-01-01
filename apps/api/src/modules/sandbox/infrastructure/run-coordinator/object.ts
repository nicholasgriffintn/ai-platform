import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import {
  NO_STORE,
  sandboxRunControlSchema,
  type SandboxPreviewSessionRecord,
  type SandboxRunControl,
  type SandboxRunDispatchMessage,
  type SandboxRunEvent,
} from "@ngriffin_uk/polychat-schemas";
import { omitUndefinedProperties } from "@ngriffin_uk/polychat-utility-core";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";
import { Agent, type FiberContext, type FiberRecoveryContext, type StartFiberResult } from "agents";

import { processSandboxRunDispatch } from "~/modules/sandbox/application/dispatch";
import { createSandboxSyncNotifier } from "~/modules/sandbox/application/sync-events";
import type { IEnv } from "~/types";

import {
  parseSandboxDispatchRecoveryMessage,
  SANDBOX_RUN_DISPATCH_FIBER_NAME,
  type SandboxDispatchFiberSnapshot,
} from "./fibers";
import {
  RunInstructionStore,
  type InstructionRequest,
  type InstructionResult,
} from "./instructions";
import { PreviewSessionStore, type PreviewSessionResult } from "./preview-sessions";
import type { CoordinatorEventEnvelope, CoordinatorInstructionEnvelope } from "./types";

const logger = getLogger({ prefix: "modules/sandbox/run-coordinator" });

const CONTROL_KEY = "control";
const EVENTS_KEY = "events";
const EVENT_INDEX_KEY = "event-index";
const MAX_STORED_EVENTS = 500;
const TERMINAL_EVENTS = new Set(["run_completed", "run_failed", "run_cancelled"]);

export type RunControlUpdate = Partial<Omit<SandboxRunControl, "runId">> & {
  expectedUpdatedAt?: string;
};

export interface SandboxRunCoordinatorRpc {
  startDispatch(message: SandboxRunDispatchMessage): Promise<StartFiberResult>;
  readControl(): Promise<SandboxRunControl | null>;
  initControl(control: SandboxRunControl): Promise<void>;
  updateControl(update: RunControlUpdate): Promise<SandboxRunControl | null>;
  recordEvent(event: SandboxRunEvent): Promise<void>;
  listEvents(after: number): Promise<CoordinatorEventEnvelope[]>;
  submitInstruction(request: InstructionRequest): Promise<InstructionResult>;
  listInstructions(after: number): Promise<CoordinatorInstructionEnvelope[]>;
  createPreview(session: SandboxPreviewSessionRecord): Promise<PreviewSessionResult>;
  readPreview(previewId: string): Promise<SandboxPreviewSessionRecord | null>;
  consumePreview(previewId: string, bootstrapJti: string): Promise<PreviewSessionResult>;
  revokePreview(previewId: string): Promise<void>;
}

export class SandboxRunCoordinator extends Agent<IEnv> implements SandboxRunCoordinatorRpc {
  private notifySync = createSandboxSyncNotifier(this.env, (work) => this.ctx.waitUntil(work));
  private previews = new PreviewSessionStore(this.ctx.storage);
  private instructions = new RunInstructionStore(this.ctx.storage, (runId) =>
    this.notifySync(runId),
  );

  private broadcastEnvelope(envelope: CoordinatorEventEnvelope): void {
    const payload = JSON.stringify(envelope);

    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(payload);
      } catch (error) {
        logger.warn("Sandbox run socket could not be updated", { error });
      }
    }
  }

  private async storedControl(): Promise<SandboxRunControl | null> {
    const raw = await this.ctx.storage.get<string>(CONTROL_KEY);
    const parsed = raw ? sandboxRunControlSchema.safeParse(safeParseJson(raw)) : null;

    return parsed?.success ? parsed.data : null;
  }

  async initControl(control: SandboxRunControl): Promise<void> {
    await this.ctx.storage.put(CONTROL_KEY, JSON.stringify(sandboxRunControlSchema.parse(control)));
    this.notifySync(control.runId);
  }

  async readControl(): Promise<SandboxRunControl | null> {
    const control = await this.storedControl();

    if (
      control?.state !== "inspection" ||
      (control.inspectionExpiresAt && Date.parse(control.inspectionExpiresAt) > Date.now())
    ) {
      return control;
    }

    const settled: SandboxRunControl = {
      ...control,
      state: "cancelled",
      updatedAt: new Date().toISOString(),
    };

    await this.previews.revokeAll();
    await this.initControl(settled);

    return settled;
  }

  async updateControl({
    expectedUpdatedAt,
    ...update
  }: RunControlUpdate): Promise<SandboxRunControl | null> {
    const existing = await this.storedControl();

    if (
      !existing ||
      (expectedUpdatedAt && expectedUpdatedAt !== existing.updatedAt) ||
      (existing.state === "cancelled" && update.state && update.state !== "cancelled")
    ) {
      return null;
    }

    const next: SandboxRunControl = {
      ...existing,
      updatedAt: new Date().toISOString(),
      ...omitUndefinedProperties(update),
    };

    if (existing.state === "inspection" && next.state === "cancelled") {
      await this.previews.revokeAll();
    }

    await this.initControl(next);

    return next;
  }

  private async applyEventEffects(event: SandboxRunEvent): Promise<void> {
    if (!TERMINAL_EVENTS.has(event.type)) {
      if (event.serviceName && event.serviceStatus && event.serviceStatus !== "healthy") {
        await this.previews.revokeAll(event.serviceName);
      }

      return;
    }

    if (
      event.type === "run_cancelled" ||
      !event.inspectionWindowSeconds ||
      !event.inspectionExpiresAt
    ) {
      await this.previews.revokeAll();

      return;
    }

    const control = await this.storedControl();

    if (control) {
      await this.initControl({
        ...control,
        state: "inspection",
        updatedAt: event.completedAt ?? new Date().toISOString(),
        inspectionWindowSeconds: event.inspectionWindowSeconds,
        inspectionExpiresAt: event.inspectionExpiresAt,
        inspectionExtended: false,
      });
    }
  }

  async recordEvent(event: SandboxRunEvent): Promise<void> {
    const index = ((await this.ctx.storage.get<number>(EVENT_INDEX_KEY)) ?? 0) + 1;
    const envelope: CoordinatorEventEnvelope = {
      index,
      event,
      recordedAt: new Date().toISOString(),
    };

    await this.ctx.storage.put(EVENT_INDEX_KEY, index);
    await this.ctx.storage.put(
      EVENTS_KEY,
      JSON.stringify([...(await this.listEvents(0)), envelope].slice(-MAX_STORED_EVENTS)),
    );
    await this.applyEventEffects(event);
    this.broadcastEnvelope(envelope);

    if (event.runId) {
      this.notifySync(event.runId);
    }
  }

  async listEvents(after: number): Promise<CoordinatorEventEnvelope[]> {
    const raw = await this.ctx.storage.get<string>(EVENTS_KEY);
    const events = raw ? (safeParseJson<CoordinatorEventEnvelope[]>(raw) ?? []) : [];

    return events.filter((entry) => entry.index > after);
  }

  async submitInstruction(request: InstructionRequest): Promise<InstructionResult> {
    return this.instructions.submit(request, await this.readControl());
  }

  async listInstructions(after: number): Promise<CoordinatorInstructionEnvelope[]> {
    return this.instructions.list(after);
  }

  private async notifyPreviewChange(): Promise<void> {
    const control = await this.storedControl();

    if (control) {
      this.notifySync(control.runId);
    }
  }

  async createPreview(session: SandboxPreviewSessionRecord): Promise<PreviewSessionResult> {
    const result = await this.previews.create(session);

    await this.notifyPreviewChange();

    return result;
  }

  async readPreview(previewId: string): Promise<SandboxPreviewSessionRecord | null> {
    return this.previews.read(previewId);
  }

  async consumePreview(previewId: string, bootstrapJti: string): Promise<PreviewSessionResult> {
    const result = await this.previews.consume(previewId, bootstrapJti);

    await this.notifyPreviewChange();

    return result;
  }

  async revokePreview(previewId: string): Promise<void> {
    await this.previews.revoke(previewId);
    await this.notifyPreviewChange();
  }

  private async executeDispatchFiber(
    message: SandboxRunDispatchMessage,
    fiberContext?: Pick<FiberContext, "stash">,
  ): Promise<void> {
    const stash = (phase: SandboxDispatchFiberSnapshot["phase"], error?: string) => {
      fiberContext?.stash({
        message,
        phase,
        updatedAt: new Date().toISOString(),
        ...(error ? { error } : {}),
      } satisfies SandboxDispatchFiberSnapshot);
    };

    stash("running");
    try {
      await processSandboxRunDispatch({
        env: this.env,
        message,
        recovered: fiberContext === undefined,
      });
      stash("completed");
    } catch (error) {
      stash("error", error instanceof Error ? error.message : "Sandbox dispatch failed");
      throw error;
    }
  }

  async startDispatch(message: SandboxRunDispatchMessage): Promise<StartFiberResult> {
    return this.startFiber(
      SANDBOX_RUN_DISPATCH_FIBER_NAME,
      (fiberContext) => this.executeDispatchFiber(message, fiberContext),
      {
        idempotencyKey: message.runId,
        metadata: { message },
        waitForCompletion: false,
      },
    );
  }

  public override async onFiberRecovered(
    context: FiberRecoveryContext,
  ): Promise<{ status: "completed" } | { status: "error"; error: string } | void> {
    if (context.name !== SANDBOX_RUN_DISPATCH_FIBER_NAME) {
      return;
    }

    const message = parseSandboxDispatchRecoveryMessage(context);

    if (!message) {
      return {
        status: "error",
        error: "Recovered sandbox dispatch fiber is missing a valid message",
      };
    }

    try {
      await this.executeDispatchFiber(message);

      return { status: "completed" };
    } catch (error) {
      return {
        status: "error",
        error: error instanceof Error ? error.message : "Recovered sandbox dispatch failed",
      };
    }
  }

  public override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response(null, { status: 426 });
    }

    const { 0: client, 1: server } = new WebSocketPair();

    this.ctx.acceptWebSocket(server);
    server.send(JSON.stringify({ type: "ready", recordedAt: new Date().toISOString() }));

    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: { "Cache-Control": NO_STORE },
    });
  }

  public override async webSocketMessage(): Promise<void> {}

  public override async webSocketClose(): Promise<void> {}
}

import { THREAD_LEASE_DURATION_MS, type ThreadOperation } from "@ngriffin_uk/polychat-schemas";
import { safeParseJson } from "@ngriffin_uk/polychat-utility-server/json";
import { Agent } from "agents";

import type { IEnv } from "~/types";

const STATUS_KEY = "status";

interface StoredLease {
  status: "idle" | "running";
  currentOperation: ThreadOperation | null;
  updatedAt: string;
  expiresAt?: string;
  ownerToken?: string;
}

export type ThreadLeaseAcquisition =
  | { acquired: true; expiresAt: string }
  | { acquired: false; currentOperation: ThreadOperation | null };

export interface ConversationCoordinatorRpc {
  readOperation(): Promise<ThreadOperation | null>;
  acquireLease(kind: ThreadOperation, ownerToken: string): Promise<ThreadLeaseAcquisition>;
  renewLease(ownerToken: string): Promise<string | null>;
  releaseLease(ownerToken: string): Promise<boolean>;
}

export class ConversationCoordinator extends Agent<IEnv> implements ConversationCoordinatorRpc {
  private async activeLease(): Promise<StoredLease | null> {
    const raw = await this.ctx.storage.get<string>(STATUS_KEY);
    const lease = raw ? safeParseJson<StoredLease>(raw) : null;

    return lease?.status === "running" &&
      lease.ownerToken &&
      lease.expiresAt &&
      Date.parse(lease.expiresAt) > Date.now()
      ? lease
      : null;
  }

  private async putLease(currentOperation: ThreadOperation | null, ownerToken: string) {
    const now = Date.now();
    const expiresAt = new Date(now + THREAD_LEASE_DURATION_MS).toISOString();

    await this.ctx.storage.put(
      STATUS_KEY,
      JSON.stringify({
        status: "running",
        currentOperation,
        updatedAt: new Date(now).toISOString(),
        expiresAt,
        ownerToken,
      } satisfies StoredLease),
    );

    return expiresAt;
  }

  async readOperation(): Promise<ThreadOperation | null> {
    return (await this.activeLease())?.currentOperation ?? null;
  }

  async acquireLease(kind: ThreadOperation, ownerToken: string): Promise<ThreadLeaseAcquisition> {
    const active = await this.activeLease();

    return active
      ? { acquired: false, currentOperation: active.currentOperation }
      : { acquired: true, expiresAt: await this.putLease(kind, ownerToken) };
  }

  async renewLease(ownerToken: string): Promise<string | null> {
    const active = await this.activeLease();

    return active?.ownerToken === ownerToken
      ? this.putLease(active.currentOperation, ownerToken)
      : null;
  }

  async releaseLease(ownerToken: string): Promise<boolean> {
    const active = await this.activeLease();

    if (active?.ownerToken !== ownerToken) {
      return false;
    }

    await this.ctx.storage.delete(STATUS_KEY);

    return true;
  }
}

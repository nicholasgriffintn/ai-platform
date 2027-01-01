import type {
  SiteCollection,
  SiteCollectionRecord,
  SiteDataAction,
  SiteRuntimeActor,
  SiteRuntimeStatus,
} from "@ngriffin_uk/polychat-schemas";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";
import { DurableObject } from "cloudflare:workers";
import z from "zod/v4";

import type { DurableObjectRefusal } from "~/infrastructure/durable-objects/client";
import type { IEnv } from "~/types";

import { SiteCollectionStore } from "./collection-store";

export type SiteRuntimeResult<T> =
  | { ok: true; value: T }
  | (DurableObjectRefusal & { type: ErrorType });

export interface SiteRuntimeRpc {
  readStatus(): Promise<SiteRuntimeResult<SiteRuntimeStatus>>;
  readRecords(
    revision: number,
    collectionId: string,
  ): Promise<SiteRuntimeResult<SiteCollectionRecord[]>>;
  activate(
    revision: number,
    collections: Record<string, SiteCollection>,
  ): Promise<SiteRuntimeResult<SiteRuntimeStatus>>;
  applyAction(
    revision: number,
    action: SiteDataAction,
    actor: SiteRuntimeActor,
  ): Promise<SiteRuntimeResult<void>>;
  disable(revision: number): Promise<SiteRuntimeResult<SiteRuntimeStatus>>;
  deleteData(): Promise<SiteRuntimeResult<void>>;
}

export class SiteRuntime extends DurableObject<IEnv> implements SiteRuntimeRpc {
  private readonly store = new SiteCollectionStore(this.ctx.storage.sql);

  private attempt<T>(operation: () => T): SiteRuntimeResult<T> {
    try {
      return { ok: true, value: this.ctx.storage.transactionSync(operation) };
    } catch (error) {
      if (error instanceof AssistantError) {
        return {
          ok: false,
          status: error.statusCode ?? 500,
          error: error.message,
          type: error.type,
        };
      }

      if (error instanceof z.ZodError) {
        return {
          ok: false,
          status: 400,
          error: "Invalid app storage data",
          type: ErrorType.PARAMS_ERROR,
        };
      }

      throw error;
    }
  }

  async readStatus() {
    return this.attempt(() => this.store.status());
  }

  async readRecords(revision: number, collectionId: string) {
    return this.attempt(() => this.store.read(revision, collectionId));
  }

  async activate(revision: number, collections: Record<string, SiteCollection>) {
    return this.attempt(() => this.store.activate(revision, collections));
  }

  async applyAction(revision: number, action: SiteDataAction, actor: SiteRuntimeActor) {
    return this.attempt(() => this.store.operate(revision, action, actor));
  }

  async disable(revision: number) {
    return this.attempt(() => {
      this.store.disable(revision);

      return this.store.status();
    });
  }

  async deleteData() {
    return this.attempt(() => this.store.deleteData());
  }
}

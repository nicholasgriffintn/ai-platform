import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";
import {
  THREAD_LEASE_RENEWAL_INTERVAL_MS,
  type ThreadOperation,
} from "@ngriffin_uk/polychat-schemas";
import { generateId } from "@ngriffin_uk/polychat-utility-core";
import { AssistantError, ErrorType } from "@ngriffin_uk/polychat-utility-server/errors";

import { callDurableObject, getDurableObjectStub } from "~/infrastructure/durable-objects/client";
import type { ConversationWriteFence } from "~/modules/conversations/domain/write-fence";
import type { IEnv } from "~/types";

import type { ConversationCoordinatorRpc } from "./object";

const logger = getLogger({ prefix: "services/conversations/coordinator/client" });

type CoordinatorOutcome<T> =
  | { status: "ok"; data: T }
  | { status: "unavailable" }
  | { status: "failed" };

async function callCoordinator<T>(
  env: IEnv | undefined,
  conversationId: string,
  call: (coordinator: ConversationCoordinatorRpc) => Promise<T>,
): Promise<CoordinatorOutcome<T>> {
  const stub = getDurableObjectStub(env?.CONVERSATION_COORDINATOR, conversationId);

  if (!stub) {
    return { status: "unavailable" };
  }

  try {
    return { status: "ok", data: await callDurableObject(() => call(stub)) };
  } catch (error) {
    logger.error("Conversation coordinator call failed", { error, conversationId });

    return { status: "failed" };
  }
}

export interface ThreadLease extends ConversationWriteFence {
  readonly conversationId: string;
  readonly kind: ThreadOperation;
  readonly ownerToken: string;
  readonly expiresAt: string;
  release(): Promise<void>;
}

export interface ThreadLockRequest {
  env: IEnv | undefined;
  conversationId: string;
  kind: ThreadOperation;
}

export type ThreadLockFailure = {
  acquired: false;
  currentOperation: ThreadOperation | null;
  reason: "busy" | "unavailable";
};

export type ThreadLockAcquisition = { acquired: true; lease: ThreadLease } | ThreadLockFailure;

function leaseOwnershipLostError(): AssistantError {
  return new AssistantError(
    "This conversation is now owned by another operation. The stale attempt cannot save changes.",
    ErrorType.CONFLICT_ERROR,
    409,
    { reason: "lease_ownership_lost" },
  );
}

export function isThreadLeaseOwnershipLostError(error: unknown): boolean {
  return error instanceof AssistantError && error.context?.reason === "lease_ownership_lost";
}

function createThreadLease(
  request: ThreadLockRequest,
  ownerToken: string,
  initialExpiresAt: string,
): ThreadLease {
  let expiresAt = initialExpiresAt;
  let lost = false;
  let released = false;
  let renewalTimer: ReturnType<typeof setTimeout> | undefined;
  let renewalInFlight: Promise<void> | undefined;

  const stopRenewal = () => {
    if (renewalTimer !== undefined) {
      clearTimeout(renewalTimer);
      renewalTimer = undefined;
    }
  };

  const markLost = () => {
    lost = true;
    stopRenewal();
  };

  const extend = async (): Promise<boolean> => {
    const outcome = await callCoordinator(request.env, request.conversationId, (coordinator) =>
      coordinator.renewLease(ownerToken),
    );

    if (outcome.status !== "ok" || !outcome.data) {
      markLost();

      return false;
    }

    expiresAt = outcome.data;

    return true;
  };

  const renew = async () => {
    if (!released && !lost && (await extend()) && !released) {
      scheduleRenewal();
    }
  };

  const scheduleRenewal = () => {
    stopRenewal();

    renewalTimer = setTimeout(() => {
      renewalTimer = undefined;
      renewalInFlight = renew().finally(() => {
        renewalInFlight = undefined;
      });
    }, THREAD_LEASE_RENEWAL_INTERVAL_MS);
  };

  const assertOwned = async () => {
    if (released || lost || !(await extend())) {
      throw leaseOwnershipLostError();
    }

    scheduleRenewal();
  };

  const release = async () => {
    if (released) {
      return;
    }

    released = true;
    stopRenewal();
    await renewalInFlight;

    const outcome = await callCoordinator(request.env, request.conversationId, (coordinator) =>
      coordinator.releaseLease(ownerToken),
    );

    if (outcome.status !== "ok") {
      logger.error("Conversation lease release could not be confirmed", {
        conversationId: request.conversationId,
        kind: request.kind,
      });
    }
  };

  scheduleRenewal();

  return {
    conversationId: request.conversationId,
    kind: request.kind,
    ownerToken,
    get expiresAt() {
      return expiresAt;
    },
    assertOwned,
    release,
  };
}

export async function acquireThread(params: ThreadLockRequest): Promise<ThreadLockAcquisition> {
  const ownerToken = generateId();
  const outcome = await callCoordinator(params.env, params.conversationId, (coordinator) =>
    coordinator.acquireLease(params.kind, ownerToken),
  );

  if (outcome.status !== "ok") {
    return { acquired: false, currentOperation: null, reason: "unavailable" };
  }

  const { data } = outcome;

  return data.acquired === false
    ? { acquired: false, currentOperation: data.currentOperation, reason: "busy" }
    : { acquired: true, lease: createThreadLease(params, ownerToken, data.expiresAt) };
}

export async function getActiveThreadOperation(params: {
  env: IEnv | undefined;
  conversationId: string;
}): Promise<ThreadOperation | null | undefined> {
  const outcome = await callCoordinator(params.env, params.conversationId, (coordinator) =>
    coordinator.readOperation(),
  );

  if (outcome.status === "unavailable") {
    return undefined;
  }

  if (outcome.status === "failed") {
    throw new AssistantError(
      "Conversation status is temporarily unavailable",
      ErrorType.EXTERNAL_API_ERROR,
    );
  }

  return outcome.data;
}

export function threadBusyError(currentOperation?: ThreadOperation | null): AssistantError {
  return new AssistantError(
    currentOperation
      ? `This conversation is already working on something (${currentOperation}). Try again once it finishes.`
      : "This conversation is already working on something. Try again once it finishes.",
    ErrorType.CONFLICT_ERROR,
    409,
  );
}

export function threadLockError(failure: ThreadLockFailure): AssistantError {
  if (failure.reason === "unavailable") {
    return new AssistantError(
      "Conversation coordination is temporarily unavailable. Try again shortly.",
      ErrorType.EXTERNAL_API_ERROR,
      503,
    );
  }

  return threadBusyError(failure.currentOperation);
}

export async function withThreadLock<T>(
  params: ThreadLockRequest,
  run: (lease: ThreadLease) => Promise<T>,
): Promise<T> {
  const lock = await acquireThread(params);

  if (lock.acquired === false) {
    throw threadLockError(lock);
  }

  try {
    await lock.lease.assertOwned();

    return await run(lock.lease);
  } finally {
    await lock.lease.release();
  }
}

export async function withThreadLockIfFree<T>(
  params: ThreadLockRequest,
  run: (lease: ThreadLease) => Promise<T>,
): Promise<T | null> {
  const lock = await acquireThread(params);

  if (lock.acquired === false) {
    return null;
  }

  try {
    await lock.lease.assertOwned();

    return await run(lock.lease);
  } finally {
    await lock.lease.release();
  }
}

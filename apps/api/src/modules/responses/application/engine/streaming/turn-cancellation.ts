import { getLogger } from "@ngriffin_uk/polychat-ai-telemetry";

const FAST_POLL_INTERVAL_MS = 1_000;
const FAST_POLL_WINDOW_MS = 30_000;
const SLOW_POLL_INTERVAL_MS = 5_000;

const logger = getLogger({ prefix: "services/chat/streaming/turn-cancellation" });

export interface TurnStopSignal {
  signal: AbortSignal;
  shouldStop: () => boolean;
  wasCancellationObserved: () => boolean;
  stop: () => void;
}

export function watchTurnCancellation(params: {
  completionId: string;
  isRunCancellationRequested?: () => Promise<boolean>;
}): TurnStopSignal {
  const { completionId, isRunCancellationRequested } = params;
  const startedAt = Date.now();
  const controller = new AbortController();
  let stopRequested = false;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const nextIntervalMs = () =>
    Date.now() - startedAt < FAST_POLL_WINDOW_MS ? FAST_POLL_INTERVAL_MS : SLOW_POLL_INTERVAL_MS;

  const scheduleNext = () => {
    if (stopped || !isRunCancellationRequested) {
      return;
    }

    timer = setTimeout(tick, nextIntervalMs());
  };

  const tick = () => {
    if (stopped || !isRunCancellationRequested) {
      return;
    }

    void isRunCancellationRequested()
      .then((cancelled) => {
        stopRequested ||= cancelled;

        if (cancelled) {
          controller.abort();
        }

        return cancelled;
      })
      .catch((error) => {
        logger.error("Failed to read the run cancellation state", { error, completionId });
      })
      .finally(() => {
        if (!stopRequested) {
          scheduleNext();
        }
      });
  };

  scheduleNext();

  return {
    signal: controller.signal,
    shouldStop: () => stopRequested,
    wasCancellationObserved: () => stopRequested,
    stop: () => {
      stopped = true;
      clearTimeout(timer);
    },
  };
}

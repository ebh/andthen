import { backoffDelayMs } from "../api/live";
import type { ApiFailure } from "../api/api";
import { isAppHidden, onRetryChance } from "../platform/platformRetryChance";

/** Loads again after a load failed, so that nobody has to press "Try again" to get a page back. */
export interface LoadRetry {
  /**
   * Loads again after a wait that grows with each failure in a row, or as soon as the network is
   * back. While nobody can see the page it waits until they can. Does nothing for a failure that
   * would only come again.
   */
  after: (failure: ApiFailure) => void;
  /** Drops the wait: another load has started, or the page has gone. */
  cancel: () => void;
  /** A load worked: drops the wait, and the next failure waits the shortest time again. */
  reset: () => void;
}

export function createLoadRetry(load: () => void): LoadRetry {
  let failuresInARow = 0;
  let stopWaiting: (() => void) | null = null;

  const cancel = (): void => {
    stopWaiting?.();
    stopWaiting = null;
  };

  return {
    after(failure) {
      cancel();
      if (!mayPass(failure)) {
        return;
      }

      const loadNow = (): void => {
        if (isAppHidden()) {
          return;
        }

        cancel();
        load();
      };
      const timer = setTimeout(loadNow, backoffDelayMs(failuresInARow, Math.random()));
      const stopListening = onRetryChance(loadNow);
      failuresInARow += 1;
      stopWaiting = () => {
        clearTimeout(timer);
        stopListening();
      };
    },
    cancel,
    reset() {
      cancel();
      failuresInARow = 0;
    },
  };
}

/** Whether the same request may work later: the network was gone, or the server was in trouble. */
export function mayPass(failure: ApiFailure): boolean {
  return failure.type === "network" || ("status" in failure && failure.status >= 500);
}

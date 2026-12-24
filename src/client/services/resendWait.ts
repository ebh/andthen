import { createStore, type Store } from "./store";

/** How long the reader waits before asking for another emailed code. */
export const RESEND_WAIT_SECONDS = 30;

export interface ResendWait extends Store<number> {
  /** Starts the wait again, once a new code has been sent. */
  restart: () => void;
}

/** The whole seconds left before a new code can be sent, counted while the code step is on screen. */
export function createResendWait(now: () => number = Date.now): ResendWait {
  let endsAt = now() + RESEND_WAIT_SECONDS * 1000;
  const secondsLeft = createStore(RESEND_WAIT_SECONDS, () => {
    const ticking = setInterval(tick, 1000);

    return () => {
      clearInterval(ticking);
    };
  });

  function tick(): void {
    secondsLeft.update(() => Math.max(0, Math.ceil((endsAt - now()) / 1000)));
  }

  return {
    subscribe: secondsLeft.subscribe,
    getSnapshot: secondsLeft.getSnapshot,
    restart: () => {
      endsAt = now() + RESEND_WAIT_SECONDS * 1000;
      tick();
    },
  };
}

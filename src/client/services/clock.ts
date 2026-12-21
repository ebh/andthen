import { createStore, type Store } from "./store";

/** The current time in epoch ms, refreshed every `intervalMs` while someone reads it. */
export function createClock(intervalMs: number): Store<number> {
  const clock = createStore(Date.now(), () => {
    const timer = setInterval(() => {
      clock.update(() => Date.now());
    }, intervalMs);

    return () => {
      clearInterval(timer);
    };
  });

  return clock;
}

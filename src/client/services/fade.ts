import { createStore, type Store } from "./store";

const HOLD_MS = 840;
const END_MS = 2400;
const STILL_MS = 3000;
const FRAME_MS = 33;

export function createFade(still: boolean): Store<number> {
  const fade = createStore(1, () => {
    const startedAt = Date.now();
    const timer = setInterval(() => {
      const strength = strengthAt(Date.now() - startedAt, still);
      fade.update(() => strength);
      if (strength === 0) {
        clearInterval(timer);
      }
    }, FRAME_MS);

    return () => {
      clearInterval(timer);
    };
  });

  return fade;
}

function strengthAt(elapsed: number, still: boolean): number {
  if (still) {
    return elapsed < STILL_MS ? 1 : 0;
  }
  const left = 1 - (elapsed - HOLD_MS) / (END_MS - HOLD_MS);

  return Math.min(1, Math.max(0, left)) ** 2;
}

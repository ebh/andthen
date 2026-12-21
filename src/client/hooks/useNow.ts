import { useState, useSyncExternalStore } from "react";

import { createClock } from "../services/clock";

/** The current time in epoch ms, refreshed every `intervalMs`. The interval is read once, on mount. */
export function useNow(intervalMs: number): number {
  const [clock] = useState(() => createClock(intervalMs));

  return useSyncExternalStore(clock.subscribe, clock.getSnapshot);
}

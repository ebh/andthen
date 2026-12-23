import { useState } from "react";

import { createStore, type WritableStore } from "../services/store";
import { useStore } from "./useStore";

/** As long as a wait can be before a person wonders whether anything is happening. */
export const UNNOTICED_WAIT_MS = 1000;

/**
 * Whether the page has been waiting long enough to say so. A reply mostly comes sooner, and a spinner
 * that comes and goes in that time is only a flash.
 */
export function useHasWaited(): boolean {
  const [waited] = useState(() => {
    const store: WritableStore<boolean> = createStore(false, () => {
      const timer = setTimeout(() => {
        store.update(() => true);
      }, UNNOTICED_WAIT_MS);

      return () => {
        clearTimeout(timer);
      };
    });

    return store;
  });

  return useStore(waited);
}

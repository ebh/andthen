import { useState } from "react";

/** Longer than the gap between the two presses of a double click or tap. */
export const EARLY_PRESS_MS = 500;

/**
 * Wraps a press so that it does nothing in the first moment after the caller mounts. For a button
 * that agrees to something and can appear where the last press landed.
 */
export function useIgnoreEarlyPress(): (press: () => void) => () => void {
  const [mountedAt] = useState(() => performance.now());

  return (press) => () => {
    if (performance.now() - mountedAt >= EARLY_PRESS_MS) {
      press();
    }
  };
}

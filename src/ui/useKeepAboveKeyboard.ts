import type { RefObject } from "react";

/**
 * A browser lifts the focused field above its on-screen keyboard itself, so there is nothing to
 * do. The store apps scroll the page in `useKeepAboveKeyboard.native.ts`.
 */
export function useKeepAboveKeyboard(
  _target: RefObject<unknown>,
  _clearanceBelow = 0,
): {
  onFocus: () => void;
  onBlur: () => void;
} {
  return { onFocus: () => undefined, onBlur: () => undefined };
}

import type { RefObject } from "react";

import type { Store } from "../../client/services/store";

/**
 * A browser lifts the focused field above its on-screen keyboard itself, so there is nothing to
 * do. The store apps scroll the page in `useKeepAboveKeyboard.native.ts`.
 */
export function useKeepAboveKeyboard(
  _target: RefObject<unknown>,
  _clearanceBelow?: Store<number>,
): {
  onFocus: () => void;
  onBlur: () => void;
} {
  return { onFocus: () => undefined, onBlur: () => undefined };
}

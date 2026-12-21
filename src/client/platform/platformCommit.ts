import { flushSync } from "react-dom";

/**
 * Updates the page, then calls `next` with the page already changed, such as to focus what the
 * update revealed. Call it from an event handler. The store apps get `platformCommit.native.ts`.
 */
export function updateThen(update: () => void, next: () => void): void {
  flushSync(update);
  next();
}

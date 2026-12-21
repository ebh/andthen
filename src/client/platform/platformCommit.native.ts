/**
 * Updates the page, then calls `next` with the page already changed. Call it from a press handler:
 * React Native has no public `flushSync`, but React commits what a press changes in a microtask,
 * which it queues before this one. Outside a press, such as when a sheet is dismissed or an alert
 * is answered, `next` can run before the page changes, so it must not need the new page.
 */
export function updateThen(update: () => void, next: () => void): void {
  update();
  queueMicrotask(next);
}

/** Calls `listener` as the page is hidden or closed: a tab switch, another app or a locked phone. */
export function onLeavingApp(listener: () => void): void {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      listener();
    }
  });
  // Safari can close a page without hiding it first.
  window.addEventListener("pagehide", listener);
}

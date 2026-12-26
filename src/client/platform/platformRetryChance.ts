/** Whether nobody can see the page: its tab is behind another, or the window is minimised. */
export function isAppHidden(): boolean {
  return document.visibilityState === "hidden";
}

/** Whether the browser knows that it has no connection. */
export function isOffline(): boolean {
  return !navigator.onLine;
}

/**
 * Calls `listener` when a load that failed is worth another try: the browser says the network is
 * back, or the page is shown again. Returns a function that stops it.
 */
export function onRetryChance(listener: () => void): () => void {
  const ifShown = (): void => {
    if (!isAppHidden()) {
      listener();
    }
  };
  window.addEventListener("online", ifShown);
  document.addEventListener("visibilitychange", ifShown);

  return () => {
    window.removeEventListener("online", ifShown);
    document.removeEventListener("visibilitychange", ifShown);
  };
}

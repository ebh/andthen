/** Nothing to tell: the store app has no tabs. */
export function tellOtherTabs(): void {
  // No other tabs.
}

/** Never calls `listener`: the store app has no tabs. */
export function onSignOutInTab(_listener: () => void): () => void {
  return () => undefined;
}

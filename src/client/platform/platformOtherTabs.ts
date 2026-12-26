const CHANNEL = "signed-out";
// Safari before 15.4 has no such channel. Its other tabs hear of a sign-out when Clerk next asks.
const hasChannels = (): boolean => typeof BroadcastChannel !== "undefined";

/** Tells the app's other tabs in this browser that the session they share has ended. */
export function tellOtherTabs(): void {
  if (!hasChannels()) {
    return;
  }

  const channel = new BroadcastChannel(CHANNEL);
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a channel has one origin
  channel.postMessage(null);
  channel.close();
}

/** Calls `listener` when a tab says that the session has ended. Returns a function that stops it. */
export function onSignOutInTab(listener: () => void): () => void {
  if (!hasChannels()) {
    return () => undefined;
  }

  const channel = new BroadcastChannel(CHANNEL);
  channel.addEventListener("message", listener);

  return () => {
    channel.close();
  };
}

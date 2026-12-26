/** The part of the Clerk client that `endSession` uses. */
export interface EndableClerkClient {
  /** Undefined until Clerk has loaded. */
  readonly client:
    | { readonly signedInSessions: readonly unknown[]; removeSessions: () => Promise<unknown> }
    | undefined;
}

export interface EndSessionEnvironment {
  /** Whether the device knows that it has no connection. */
  isOffline: () => boolean;
  /** Tells the app's other tabs that the session has ended. */
  tellOtherTabs: () => void;
}

/**
 * Signs out, and stays on the page. Rejects when Clerk's server did not end the session, and leaves
 * the person signed in here too. `beforehand` runs first, unless the device is offline.
 *
 * Clerk's own `signOut` ends the session on this device before it asks the server. With no
 * connection it then resolves, and the session is back at the next load, or it rejects and reports
 * neither a session nor its end. So this asks the server itself, and Clerk drops the session on
 * hearing that it has ended.
 */
export async function endSession(
  clerk: EndableClerkClient,
  { isOffline, tellOtherTabs }: EndSessionEnvironment,
  beforehand?: () => Promise<void>,
): Promise<void> {
  if (isOffline()) {
    throw new Error("There is no connection to sign out over");
  }
  await beforehand?.();
  await clerk.client?.removeSessions();
  // With no connection the request resolves too, and changes nothing.
  if (clerk.client === undefined || clerk.client.signedInSessions.length > 0) {
    throw new Error("The server did not end the session");
  }
  tellOtherTabs();
}

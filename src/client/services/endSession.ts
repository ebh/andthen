import { ANSWER_LIMIT_MS, askAgain, dropEndedSession, type ClerkClient } from "./accountSession";
import { withinTime } from "./withinTime";

/** The part of the Clerk client that `endSession` uses. */
export interface EndableClerkClient extends ClerkClient {
  readonly client:
    | (NonNullable<ClerkClient["client"]> & { removeSessions: () => Promise<unknown> })
    | undefined;
}

export interface EndSessionEnvironment {
  /** Whether the device knows that it has no connection. */
  isOffline: () => boolean;
  /** Tells the app's other tabs that the session has ended. */
  tellOtherTabs: () => void;
}

/** Neither the request nor the question after it was answered, so the session may have ended. */
export class NoAnswerError extends Error {}

/**
 * Signs out, and stays on the page. Rejects unless Clerk's server says that the session has ended, and
 * then leaves the person signed in here too. `beforehand` runs first, unless the device is offline.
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
  if (clerk.client === undefined) {
    throw new Error("Clerk has not loaded");
  }
  await beforehand?.();
  try {
    await withinTime(clerk.client.removeSessions(), ANSWER_LIMIT_MS);
  } catch {
    // The session may have ended before, or the answer that it has may be what was lost.
  }
  // With no connection the request resolves too, and changes nothing.
  const answer = (await dropEndedSession(clerk)) ? "ended" : await askAgain(clerk);
  if (answer === "noAnswer") {
    throw new NoAnswerError("Nobody said whether the session has ended");
  }
  if (answer === "signedIn") {
    throw new Error("The person is still signed in");
  }
  tellOtherTabs();
}

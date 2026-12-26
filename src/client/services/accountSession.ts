import { setSessionSource, type SessionSource } from "./sessionToken";
import { createStore, type Store } from "./store";

/** Whether someone is signed in, as far as Clerk has said. */
export type SessionState = Pick<SessionSource, "isLoaded" | "isSignedIn">;

/** The part of a Clerk session that the app reads. */
export interface ClerkSession {
  status: string;
  getToken: SessionSource["getToken"];
}

/** The part of the Clerk client that `createAccountSession` uses. */
export interface ClerkClient {
  readonly session: ClerkSession | null | undefined;
  /** Undefined until Clerk has loaded. */
  readonly client: { reload: () => Promise<unknown> } | undefined;
  /** Calls the listener at once if Clerk has loaded, then on each change. */
  addListener: (
    listener: (resources: { session?: ClerkSession | null | undefined }) => void,
  ) => () => void;
}

export interface AccountSessionEnvironment {
  /** Brings this device's stories into the account. */
  addDeviceUser: () => Promise<void>;
  /** Sends the push registration this device holds to the Worker again. */
  refreshTurnAlerts: () => Promise<void>;
  /** Calls the listener when a tab of the app has signed out. Returns a function that stops it. */
  onSignOutInTab: (listener: () => void) => () => void;
}

/**
 * Follows Clerk for as long as the app shows: gives the API client the session its requests go
 * out with, and adds the device's stories to the account whenever a session is there, on app load
 * and when someone signs in. Adding on load makes a merge that was cut short heal itself.
 */
export function createAccountSession(
  clerk: ClerkClient,
  environment: AccountSessionEnvironment,
): Store<SessionState> {
  const getToken: SessionSource["getToken"] = async (options) =>
    (await clerk.session?.getToken(options)) ?? null;

  const session = createStore<SessionState>({ isLoaded: false, isSignedIn: undefined }, () => {
    const stop = clerk.addListener((resources) => {
      const previous = session.getSnapshot();
      const next = sessionStateOf(resources.session);
      if (next.isLoaded === previous.isLoaded && next.isSignedIn === previous.isSignedIn) {
        return;
      }

      // First, so the merge below goes out as the account.
      setSessionSource({ ...next, getToken });
      session.update(() => next);
      if (next.isSignedIn === true) {
        void environment.addDeviceUser();
      }
    });
    const stopHearingTabs = environment.onSignOutInTab(() => {
      if (clerk.session !== null) {
        void askAgain(clerk);
      }
    });
    void environment.refreshTurnAlerts();

    return () => {
      stop();
      stopHearingTabs();
    };
  });

  return session;
}

/** Has Clerk ask its server who is signed in. It tells its listeners if that has changed. */
async function askAgain(clerk: ClerkClient): Promise<void> {
  try {
    await clerk.client?.reload();
  } catch {
    // Clerk asks again by itself when the reader comes back to the tab.
  }
}

/**
 * What a Clerk session says, as Clerk's own `useAuth` reads it: undefined while Clerk loads or
 * switches sessions, null when nobody is signed in. A `pending` session still has a sign-in step
 * to finish, so it is not signed in yet.
 */
export function sessionStateOf(session: ClerkSession | null | undefined): SessionState {
  if (session === undefined) {
    return { isLoaded: false, isSignedIn: undefined };
  }

  return { isLoaded: true, isSignedIn: session !== null && session.status !== "pending" };
}

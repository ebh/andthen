import { createContext, useContext } from "react";

import type { SessionState } from "../services/accountSession";
import type { Store } from "../services/store";

export interface AccountSessionValue extends SessionState {
  /** The session itself, for a service that follows it. */
  session: Store<SessionState>;
  /**
   * Ends the session and stays on the page. Rejects, with the person still signed in, when Clerk's
   * server can't be asked. `beforehand` runs first, while the session can still authorise a request,
   * unless the device is offline. Clears no draft, unlike the "Sign out" button.
   */
  end: (beforehand?: () => Promise<void>) => Promise<void>;
}

export const AccountSessionContext = createContext<AccountSessionValue | null>(null);

/** Whether someone is signed in. Throws outside an `AccountSessionProvider`. */
export function useAccountSession(): AccountSessionValue {
  const value = useContext(AccountSessionContext);
  if (value === null) {
    throw new Error("useAccountSession needs an AccountSessionProvider above it");
  }

  return value;
}

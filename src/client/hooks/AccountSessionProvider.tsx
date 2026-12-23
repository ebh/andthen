import { useClerk } from "@clerk/expo";
import { useMemo, useState, useSyncExternalStore, type ReactNode } from "react";

import { addDeviceUserToAccount } from "../services/account";
import { createAccountSession } from "../services/accountSession";
import { startTurnAlerts } from "../services/turnAlerts";
import { AccountSessionContext, type AccountSessionValue } from "./useAccountSession";

/**
 * Follows Clerk's session for the whole app. Mount it once, inside `ClerkProvider` and above
 * every page: the API client learns from it whom a request goes out as.
 */
export function AccountSessionProvider({ children }: { children: ReactNode }) {
  const clerk = useClerk();
  const [session] = useState(() =>
    createAccountSession(clerk, {
      addDeviceUser: addDeviceUserToAccount,
      refreshTurnAlerts: startTurnAlerts,
    }),
  );
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const value = useMemo<AccountSessionValue>(
    () => ({
      ...state,
      session,
      // Without a callback Clerk opens the home page once the session has ended.
      end: () => clerk.signOut(() => undefined),
    }),
    [state, session, clerk],
  );

  return <AccountSessionContext.Provider value={value}>{children}</AccountSessionContext.Provider>;
}

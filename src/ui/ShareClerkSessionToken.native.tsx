import { useEffect } from "react";

import { setSessionSource } from "../client/sessionToken";

/**
 * Sends no session token from the store apps, so a session Clerk already holds, from an earlier
 * build, cannot make every request fail with `invalid_session_token`. Until #79 brings sign-in to
 * the apps, they use the device identity only.
 *
 * It reports Clerk as loaded with no token, because with no source at all the API client waits
 * out its sign-in timeout before the first request of every launch.
 */
export function ShareClerkSessionToken() {
  useEffect(() => {
    setSessionSource({ isLoaded: true, getToken: () => Promise.resolve(null) });
  }, []);

  return null;
}

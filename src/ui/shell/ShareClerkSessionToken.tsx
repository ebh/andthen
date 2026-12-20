import { useAuth } from "@clerk/expo";
import { useEffect } from "react";

import { setSessionSource } from "../../client/services/sessionToken";

/** Hands Clerk's auth state to `src/client/api/api.ts`, which can't call hooks. Renders nothing. */
export function ShareClerkSessionToken() {
  const { isLoaded, isSignedIn, getToken } = useAuth();

  useEffect(() => {
    setSessionSource({ isLoaded, isSignedIn, getToken });
  }, [isLoaded, isSignedIn, getToken]);

  return null;
}

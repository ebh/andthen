import { clerkFailureMessage } from "../logic/clerkFailureMessage";

export type GoogleSignInOutcome =
  | { type: "signed_in" }
  | { type: "cancelled" }
  | { type: "failed"; message: string };

/** The part of Clerk's `startSSOFlow` that this module reads. */
export type StartSSOFlow = (params: { strategy: "oauth_google" }) => Promise<{
  createdSessionId: string | null;
  authSessionResult: { type: string } | null;
}>;

/**
 * Opens Google's consent page and says how the attempt ended. Clerk activates the session itself,
 * so `signed_in` needs nothing more from the caller. Closing the browser is not an error.
 */
export async function signInWithGoogle(startSSOFlow: StartSSOFlow): Promise<GoogleSignInOutcome> {
  let result;
  try {
    result = await startSSOFlow({ strategy: "oauth_google" });
  } catch (error) {
    return {
      type: "failed",
      message: clerkFailureMessage(error, "Couldn’t sign in with Google. Try again."),
    };
  }

  if (result.authSessionResult === null) {
    return { type: "failed", message: "Sign-in isn’t ready yet. Try again in a moment." };
  }
  if (result.authSessionResult.type !== "success") {
    return { type: "cancelled" };
  }

  return result.createdSessionId === null
    ? { type: "failed", message: "Google didn’t finish signing you in. Try again." }
    : { type: "signed_in" };
}

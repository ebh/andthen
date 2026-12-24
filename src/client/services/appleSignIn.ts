import { clerkFailureMessage } from "../logic/clerkFailureMessage";

export type AppleSignInOutcome =
  | { type: "signed_in" }
  | { type: "cancelled" }
  | { type: "failed"; message: string };

/** The part of Clerk's `startAppleAuthenticationFlow` that this module reads. */
export type StartAppleFlow = () => Promise<{
  createdSessionId: string | null;
  setActive?: ((params: { session: string }) => Promise<unknown>) | undefined;
}>;

export interface AppleSignInEnvironment {
  startAppleFlow: StartAppleFlow;
  /** The ids of the Clerk client's current sign-in and sign-up attempts. */
  attemptIds: () => readonly (string | undefined)[];
}

const FALLBACK = "Couldn’t sign in with Apple. Try again.";

/**
 * Shows Apple's sheet and says how the attempt ended. Clerk leaves the new session inactive, so
 * this activates it. Closing the sheet is not an error.
 *
 * Clerk answers a closed sheet and an unfinished sign-in alike, with no session, and the statuses
 * on its attempts can be left over from an earlier try. An unfinished sign-in has made a new
 * attempt, and a closed sheet has not.
 */
export async function signInWithApple({
  startAppleFlow,
  attemptIds,
}: AppleSignInEnvironment): Promise<AppleSignInOutcome> {
  const earlierIds = attemptIds();
  try {
    const { createdSessionId, setActive } = await startAppleFlow();
    // Clerk hands out `setActive` only once it has loaded.
    if (setActive === undefined) {
      return { type: "failed", message: "Sign-in isn’t ready yet. Try again in a moment." };
    }
    if (createdSessionId !== null) {
      await setActive({ session: createdSessionId });

      return { type: "signed_in" };
    }
  } catch (error) {
    return { type: "failed", message: clerkFailureMessage(error, FALLBACK) };
  }

  const madeAttempt = attemptIds().some((id) => id !== undefined && !earlierIds.includes(id));

  return madeAttempt
    ? { type: "failed", message: "Apple didn’t finish signing you in. Try again." }
    : { type: "cancelled" };
}

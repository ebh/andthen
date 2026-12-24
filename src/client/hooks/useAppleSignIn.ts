import { useClerk } from "@clerk/expo";
import { useSignInWithApple } from "@clerk/expo/apple";

import { signInWithApple, type AppleSignInOutcome } from "../services/appleSignIn";

/** Starts Apple's native sign-in. Call it only where `offersAppleSignIn` is true. */
export function useAppleSignIn(): () => Promise<AppleSignInOutcome> {
  const clerk = useClerk();
  const { startAppleAuthenticationFlow } = useSignInWithApple();

  return () =>
    signInWithApple({
      startAppleFlow: startAppleAuthenticationFlow,
      // `client` is missing until Clerk has loaded, whatever its type says.
      attemptIds: () => (clerk.loaded ? [clerk.client.signIn.id, clerk.client.signUp.id] : []),
    });
}

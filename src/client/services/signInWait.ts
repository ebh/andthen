import { gaveUpOnSignInState, sessionIsLoaded } from "./sessionToken";
import { createStore, type Store } from "./store";

const ranOut = createStore(false, () => {
  void (async () => {
    await sessionIsLoaded();
    ranOut.update(gaveUpOnSignInState);
  })();

  return () => undefined;
});

/**
 * Whether the wait for Clerk has run out, for a page that shows who is signed in. A browser that
 * blocks Clerk then sees what anyone signed out sees, and not a page that loads for good.
 */
export const signInWaitRanOut: Store<boolean> = ranOut;

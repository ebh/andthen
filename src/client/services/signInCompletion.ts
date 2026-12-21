import type { SessionState } from "./accountSession";
import { createStore, type Store } from "./store";

export interface SignInCompletionEnvironment {
  /** Brings this device's stories into the account. Settles once the account holds them. */
  addDeviceUser: () => Promise<void>;
  /** Opens the home page in place of the sign-in page. */
  openHome: () => void;
}

/**
 * Whether the sign-in page is finishing a sign-in rather than asking for one. Once a session is
 * there, on arrival or later, it brings this device's stories into the account and then opens the
 * home page, so the home page lists them. A reader who leaves the page first is not sent home.
 */
export function createSignInCompletion(
  session: Store<SessionState>,
  { addDeviceUser, openHome }: SignInCompletionEnvironment,
): Store<boolean> {
  let shown = false;
  let running = false;

  const finishing = createStore(isSignedIn(), () => {
    shown = true;
    follow();
    const stop = session.subscribe(follow);

    return () => {
      shown = false;
      stop();
    };
  });

  function follow(): void {
    finishing.update(isSignedIn);
    if (isSignedIn() && !running) {
      void finish();
    }
  }

  async function finish(): Promise<void> {
    running = true;
    await addDeviceUser();
    running = false;
    if (shown && isSignedIn()) {
      openHome();
    }
  }

  function isSignedIn(): boolean {
    return session.getSnapshot().isSignedIn === true;
  }

  return finishing;
}

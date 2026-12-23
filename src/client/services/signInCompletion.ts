import type { SessionState } from "./accountSession";
import { createStore, type Store } from "./store";

/** How long finishing may take before the page says that it is slow. */
export const SLOW_AFTER_MS = 8_000;

/** `form` asks for a sign-in; `finishing` and `slow` bring this device's stories into the account. */
export type SignInStage = "form" | "finishing" | "slow";

export interface SignInCompletionEnvironment {
  /** Brings this device's stories into the account. Settles once the account holds them. */
  addDeviceUser: () => Promise<void>;
  /** Opens the page the reader came for in place of the sign-in page. */
  openNextPage: () => void;
}

/**
 * What the sign-in page shows: the form, or a sign-in that is finishing. Once a session is
 * there, on arrival or later, it brings this device's stories into the account and then opens the
 * next page, so that page finds them there. A reader who leaves the page first is not sent on.
 */
export function createSignInCompletion(
  session: Store<SessionState>,
  { addDeviceUser, openNextPage }: SignInCompletionEnvironment,
): Store<SignInStage> {
  let shown = false;
  let running = false;

  const stage = createStore<SignInStage>(stageNow(), () => {
    shown = true;
    follow();
    const stop = session.subscribe(follow);

    return () => {
      shown = false;
      stop();
    };
  });

  function follow(): void {
    stage.update((previous) => (previous === "slow" && isSignedIn() ? previous : stageNow()));
    if (isSignedIn() && !running) {
      void finish();
    }
  }

  async function finish(): Promise<void> {
    running = true;
    const slow = setTimeout(() => {
      stage.update((previous) => (previous === "finishing" ? "slow" : previous));
    }, SLOW_AFTER_MS);
    await addDeviceUser();
    clearTimeout(slow);
    running = false;
    if (shown && isSignedIn()) {
      openNextPage();
    }
  }

  function stageNow(): SignInStage {
    return isSignedIn() ? "finishing" : "form";
  }

  function isSignedIn(): boolean {
    return session.getSnapshot().isSignedIn === true;
  }

  return stage;
}

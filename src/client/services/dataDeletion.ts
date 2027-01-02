import { deleteMyData, isRefusedSession } from "../api/api";
import { tabStorage } from "../platform/platformTabStorage";
import { forgetDeviceToken } from "../platform/storeAppConnection";
import { tellDataDeleted } from "./dataDeleted";
import { drafts } from "./drafts";
import { dropKeptValues } from "./keptValue";
import { currentSession, getSessionToken, onSessionChange } from "./sessionToken";
import { forgetReloadedPage } from "./staleTab";
import { createStore, type Store } from "./store";
import { storyAfterSignIn } from "./storyAfterSignIn";

/** How far a deletion has got. `done` keeps what its page says, after the sign-in it was about has gone. */
export type DeletionState =
  | { type: "idle" }
  | { type: "deleting" }
  // Whose deletion failed, so that nobody else's is retried without being asked.
  | { type: "failed"; userId: string | null; apple: boolean }
  // Unconfirmed, with nobody signed in: only signing in can show what is left. `account` says whether
  // it was an account's deletion.
  | { type: "signedOut"; account: boolean; apple: boolean }
  // Someone signed in while what a device holds was being deleted, so the account is asked about.
  | { type: "signedInMeanwhile" }
  | { type: "done"; account: boolean; apple: boolean };

/** What is particular to the person deleting, as the page knows it when they agree. */
export interface Deleter {
  /** Whether they are signed in, and so agreed to delete an account. */
  account: boolean;
  /** That account's Clerk user ID; null with no account. */
  userId: string | null;
  /** Whether that account signs in with Apple. Read before the deletion, which ends the account. */
  apple: boolean;
  /** The Clerk user ID of whoever is signed in now. */
  signedInUserId: () => string | null;
  /** Switches turn notifications off on this device, without asking the server. */
  forgetAlerts: () => Promise<void>;
  signOut: () => Promise<void>;
  /** Asks Clerk about the account again, which signs out one that has been deleted. */
  recheckAccount: () => Promise<void>;
}

export interface DataDeletionEnvironment {
  deleteData: typeof deleteMyData;
  /** Each drops something personal that the device or the open app holds. */
  clearDevice: readonly (() => void)[];
  forgetDeviceToken: () => Promise<void>;
}

export interface DataDeletion extends Store<DeletionState> {
  /** Deletes, then clears up. Ignored while a deletion is out. */
  run: (deleter: Deleter) => Promise<void>;
  /** Puts away what the last deletion left on the page. Ignored while a deletion is out. */
  finish: () => void;
  /** Says the page that shows the state has opened. */
  pageShown: () => void;
  /** Says the person has left that page, with the state as it is now. */
  markLeft: () => void;
  /** Whether they have, so that coming back does not take them to what they have seen. */
  wasLeft: () => boolean;
  /** Whether a deletion has ended with that page gone, and the person has not been back to it. */
  endedUnseen: Store<boolean>;
  /** Says the person has put away what another page said of that ending. */
  putAway: () => void;
}

/** One call takes a few stories and answers `stale_turn` while some are left, so it is made again. */
export const DELETE_CALLS = 20;

/** How long one step of clearing up may take before the next one starts anyway. */
export const STEP_LIMIT_MS = 10_000;

type Answer = "deleted" | "failed" | "notAsAgreed";

export function createDataDeletion(environment: DataDeletionEnvironment): DataDeletion {
  const state = createStore<DeletionState>({ type: "idle" });

  // Told apart from nobody signing in at all, as a session that has ended again may have taken what
  // the device held with it.
  let signIns = 0;
  let stateWhenLeft: DeletionState | null = null;
  let isPageShown = false;
  const endedUnseen = createStore(false);
  const forget = (): void => {
    endedUnseen.update(() => false);
    state.update(() => ({ type: "idle" }));
  };
  const end = (outcome: DeletionState): void => {
    endedUnseen.update(() => !isPageShown && outcome.type !== "idle");
    state.update(() => outcome);
  };

  onSessionChange(() => {
    const deletion = state.getSnapshot();
    if (currentSession() !== null) {
      signIns += 1;
      // A device's retry would speak for the device alone, which the sign-in moves to the account.
      const devicesFailure = deletion.type === "failed" && deletion.userId === null;
      // What became of someone else's data is not for this person to be told.
      if (deletion.type === "signedOut" || deletion.type === "done" || devicesFailure) {
        forget();
      }
    } else if (deletion.type === "failed" && deletion.userId !== null) {
      state.update(() => ({ type: "signedOut", account: true, apple: deletion.apple }));
    } else if (deletion.type === "signedInMeanwhile") {
      forget();
    }
  });

  // Each call goes out only as who agreed: an account's with its token, any other with none.
  async function deleteOnServer(
    deleter: Deleter,
    signInsBefore: number,
    callsLeft: number,
  ): Promise<Answer> {
    const { account, userId, signedInUserId } = deleter;
    const asAgreed = (): boolean =>
      account
        ? userId !== null && signedInUserId() === userId
        : currentSession() === null && signIns === signInsBefore;

    const result = await environment.deleteData(
      (token) => asAgreed() && (!account || token !== null),
      STEP_LIMIT_MS,
    );
    if (result.ok) {
      return "deleted";
    }
    const { failure } = result;
    const code = failure.type === "rejected" ? failure.code : null;
    // A device that names nobody may have had what it held moved to an account. One whose stories are
    // in an account already is refused without its session.
    if (!asAgreed() || code === "not_found" || isRefusedSession(failure)) {
      return "notAsAgreed";
    }

    return code === "stale_turn" && callsLeft > 1
      ? deleteOnServer(deleter, signInsBefore, callsLeft - 1)
      : afterFailure(deleter);
  }

  return {
    subscribe: state.subscribe,
    getSnapshot: state.getSnapshot,
    async run(deleter) {
      const { account, apple, forgetAlerts, signOut } = deleter;
      if (state.getSnapshot().type === "deleting") {
        return;
      }

      state.update(() => ({ type: "deleting" }));
      const answer = await deleteOnServer(deleter, signIns, DELETE_CALLS);
      if (answer !== "deleted") {
        end(unconfirmed(answer, deleter));
        return;
      }

      // The data has gone, so a step that fails must not keep the others from running.
      await inTurn([
        ...environment.clearDevice,
        forgetAlerts,
        environment.forgetDeviceToken,
        ...(account ? [signOut] : []),
      ]);
      end({ type: "done", account, apple });
    },
    finish() {
      if (state.getSnapshot().type !== "deleting") {
        forget();
      }
    },
    pageShown() {
      isPageShown = true;
      endedUnseen.update(() => false);
    },
    markLeft() {
      isPageShown = false;
      stateWhenLeft = state.getSnapshot();
    },
    wasLeft: () => state.getSnapshot() === stateWhenLeft,
    endedUnseen,
    putAway() {
      stateWhenLeft = state.getSnapshot();
      endedUnseen.update(() => false);
    },
  };
}

// Clerk goes on showing the session of an account that has been deleted, as when the answer to
// that deletion was lost, until it is asked again. With no token to be had, no retry can be sent.
async function afterFailure(deleter: Deleter): Promise<Answer> {
  const { account, userId, signedInUserId, recheckAccount } = deleter;
  if (!account) {
    return "failed";
  }
  await tolerate(async () => {
    if (currentSession() !== null && (await getSessionToken()) === null) {
      await recheckAccount();
    }
  });

  return signedInUserId() === userId ? "failed" : "notAsAgreed";
}

function unconfirmed(
  answer: Exclude<Answer, "deleted">,
  { account, userId, apple, signedInUserId }: Deleter,
): DeletionState {
  if (answer === "failed") {
    return { type: "failed", userId, apple };
  }
  if (!account) {
    return currentSession() === null
      ? { type: "signedOut", account: false, apple: false }
      : { type: "signedInMeanwhile" };
  }
  const now = signedInUserId();

  // Someone else is there, who is asked before anything of theirs is deleted.
  return now !== null && now !== userId
    ? { type: "idle" }
    : { type: "signedOut", account: true, apple };
}

async function inTurn([step, ...rest]: readonly (() => unknown)[]): Promise<void> {
  if (step !== undefined) {
    await tolerate(step);
    await inTurn(rest);
  }
}

async function tolerate(step: () => unknown): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, STEP_LIMIT_MS);
  });
  try {
    await Promise.race([step(), late]);
  } catch (error) {
    console.warn("A step of deleting failed", error);
  } finally {
    clearTimeout(timer);
  }
}

export const dataDeletion = createDataDeletion({
  deleteData: deleteMyData,
  clearDevice: [
    () => {
      drafts.clearAll();
    },
    () => {
      storyAfterSignIn.forget();
    },
    () => {
      forgetReloadedPage(tabStorage);
    },
    dropKeptValues,
    tellDataDeleted,
  ],
  forgetDeviceToken,
});

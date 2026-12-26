import { drafts } from "./drafts";
import { NoAnswerError } from "./endSession";
import { currentSession, onSessionChange } from "./sessionToken";
import { createStore, type Store } from "./store";
import type { TurnAlerts } from "./turnAlerts";
import { withinTime } from "./withinTime";

/** How far signing out has got. Once it works out, the session itself says so. */
export type SignOutState =
  | { type: "idle" }
  | { type: "signingOut" }
  /** `alertsLost` when it switched turn notifications off and could not switch them on again. */
  | { type: "failed"; alertsLost: boolean };

export interface SignOutEnvironment {
  /** Ends the session after `beforehand`. Rejects when the session did not end. */
  end: (beforehand: () => Promise<void>) => Promise<void>;
  alerts: Pick<TurnAlerts, "getSnapshot" | "start" | "turnOn" | "turnOff">;
}

export interface SignOut extends Store<SignOutState> {
  /** Signs out. Ignored while a sign-out is under way. */
  run: (environment: SignOutEnvironment) => Promise<void>;
  /** Says the page that shows the state has opened. */
  pageShown: () => void;
  /** Says the person has left that page, and with it a failure that it showed. */
  markLeft: () => void;
  /** Whether signing out has failed with that page gone, and the person has not been back to it. */
  failedUnseen: Store<boolean>;
  /** Says the person has put away what another page said of that failure. */
  putAway: () => void;
}

/**
 * How long each step for the alerts may take. With the two waits of `endSession`, someone who stays
 * signed in is told so in about half a minute.
 */
export const TURN_OFF_LIMIT_MS = 10_000;
export const TURN_ON_LIMIT_MS = 5000;

/** Outlives the page it is asked for on, so that whoever comes back to it hears how it ended. */
export function createSignOut(clearDevice: () => void): SignOut {
  const state = createStore<SignOutState>({ type: "idle" });
  let isPageShown = false;
  const failedUnseen = createStore(false);
  // Those that a failed sign-out left on, for the session that goes on.
  let alertsLeftOn: SignOutEnvironment["alerts"] | null = null;
  const putAway = (): void => {
    failedUnseen.update(() => false);
    if (state.getSnapshot().type === "failed") {
      state.update(() => ({ type: "idle" }));
    }
  };

  // A step that was given up on goes on, so what was said of the alerts can stop being true.
  const correctLate = async (
    failure: SignOutState,
    restored: Promise<void>,
    alertsLost: () => boolean,
  ): Promise<void> => {
    await restored.catch(() => undefined);
    state.update((now) => (now === failure ? { type: "failed", alertsLost: alertsLost() } : now));
  };

  onSessionChange(() => {
    putAway();
    if (alertsLeftOn !== null) {
      void takeOffAccount(alertsLeftOn);
      alertsLeftOn = null;
    }
  });

  return {
    subscribe: state.subscribe,
    getSnapshot: state.getSnapshot,
    async run({ end, alerts }) {
      if (state.getSnapshot().type === "signingOut") {
        return;
      }

      state.update(() => ({ type: "signingOut" }));
      const hadAlerts = isOn(alerts);
      const alertsLost = (): boolean => hadAlerts && !isOn(alerts);
      const session = currentSession();
      const hasEnded = (): boolean => currentSession() !== session;
      const succeed = (): void => {
        clearDevice();
        state.update(() => ({ type: "idle" }));
      };
      let turnedOff = Promise.resolve(true);
      // Waits for a slow step to end, as two at once would leave the alerts as neither meant.
      const restoreAlerts = async (): Promise<void> => {
        await turnedOff;
        if (alertsLost() && !hasEnded()) {
          await alerts.turnOn();
        }
        if (!isOn(alerts)) {
          return;
        }
        if (hasEnded()) {
          await takeOffAccount(alerts);
        } else {
          alertsLeftOn = alerts;
        }
      };
      try {
        await end(async () => {
          // Alerts go off while the session can still authorise the Worker to delete this browser's
          // push subscription; once signed out the Worker could no longer tell whose it is.
          turnedOff = alerts.turnOff();
          if (!(await withinTime(turnedOff, TURN_OFF_LIMIT_MS))) {
            throw new Error("Turn notifications are still on");
          }
        });
        succeed();
      } catch (error) {
        // The session may have ended, and what is written from now on must never be cleared for it.
        if (error instanceof NoAnswerError) {
          clearDevice();
        }
        const restored = restoreAlerts();
        await withinTime(restored, TURN_ON_LIMIT_MS).catch(() => undefined);
        if (hasEnded()) {
          succeed();
          return;
        }
        const failure: SignOutState = { type: "failed", alertsLost: alertsLost() };
        state.update(() => failure);
        failedUnseen.update(() => !isPageShown);
        void correctLate(failure, restored, alertsLost);
      }
    },
    pageShown() {
      isPageShown = true;
      failedUnseen.update(() => false);
    },
    markLeft() {
      isPageShown = false;
      putAway();
    },
    failedUnseen,
    putAway,
  };
}

/**
 * For a session that has ended, whose alerts it can no longer switch off: the Worker takes this
 * device off the account when the device registers again as whoever is there now.
 */
async function takeOffAccount(alerts: SignOutEnvironment["alerts"]): Promise<void> {
  await withinTime(alerts.start(), TURN_ON_LIMIT_MS).catch(() => undefined);
  await alerts.turnOff();
}

function isOn(alerts: Pick<TurnAlerts, "getSnapshot">): boolean {
  const state = alerts.getSnapshot();

  return state.type === "ready" && state.on;
}

export const signOut = createSignOut(() => {
  drafts.clearAll();
});

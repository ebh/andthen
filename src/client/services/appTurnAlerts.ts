import { removeStoreAppPushToken, saveStoreAppPushToken } from "../api/api";
import { onSessionLoaded, sessionIsLoaded } from "./sessionToken";
import type { NotificationPermissionState, TurnAlerts, TurnAlertsState } from "./turnAlerts";

function noop(): void {
  // Nothing is waiting to be cancelled.
}

/** The parts of the phone that `createAppTurnAlerts` uses. */
export interface AppTurnAlertsEnvironment {
  /** False where the app cannot be pushed to: Android, until its credentials exist (#275). */
  available: boolean;
  permission(): Promise<NotificationPermissionState>;
  requestPermission(): Promise<NotificationPermissionState>;
  /** Asks Expo for this install's push token. Rejects when offline or on a device with no push. */
  pushToken(): Promise<string>;
  /** The token the Worker was last given, kept on the phone; none while alerts are off. */
  savedToken(): Promise<string | undefined>;
  saveToken(token: string): Promise<void>;
  forgetToken(): Promise<void>;
}

/**
 * "Your turn" alerts for an installed app, behind the same interface as the browser's. Unlike a
 * browser, an app cannot ask the phone whether it is subscribed, so the token it gave the Worker
 * is kept on the phone: its presence is the switch's "on", and turning off needs it to tell the
 * Worker which token to forget.
 */
export function createAppTurnAlerts(environment: AppTurnAlertsEnvironment): TurnAlerts {
  const listeners = new Set<() => void>();
  let state: TurnAlertsState = environment.available
    ? { type: "ready", on: false, busy: false, failed: false }
    : { type: "unavailable" };

  function setState(next: TurnAlertsState): void {
    state = next;
    for (const listener of listeners) {
      listener();
    }
  }

  let cancelLateRefresh = noop;

  function setReady(change: { on?: boolean; busy: boolean; failed?: boolean }): void {
    if (state.type === "ready") {
      setState({ ...state, failed: false, ...change });
    }
  }

  /**
   * Re-checks the phone on app load. A token held is sent to the Worker again, because Expo may
   * have issued a new one, and the Worker's copy must never lag behind.
   */
  async function start(): Promise<void> {
    if (state.type !== "ready") {
      return;
    }

    setReady({ busy: true });
    const permission = await environment.permission().catch(() => "default" as const);
    if (permission === "denied") {
      setState({ type: "blocked" });
      return;
    }

    const saved = await environment.savedToken().catch(() => undefined);
    const holdsToken = permission === "granted" && saved !== undefined;
    if (holdsToken) {
      // Busy until it settles: a switch-off in the middle would be undone by this refresh.
      setReady({ on: true, busy: true });
      await refreshToken(saved);
    }
    setReady({ on: holdsToken, busy: false });
  }

  // A failure is not an error to show: the next load tries again. The phone keeps the old token
  // until the Worker has the new one, so a failed attempt is retried and never strands the old.
  //
  // The refresh waits for Clerk to load: sent before, it goes out as the anonymous device user, and
  // the Worker would delete the token or move it off the signed-in account. If Clerk is slow, the
  // refresh runs when it loads. If Clerk never loads, the token stays as it was until the next
  // start; the alternative, an anonymous request, would do the damage this wait prevents.
  async function refreshToken(saved: string): Promise<void> {
    if (!(await sessionIsLoaded())) {
      cancelLateRefresh();
      cancelLateRefresh = onSessionLoaded(() => void refreshWhenIdle());
      return;
    }

    try {
      const current = await environment.pushToken();
      if (!(await saveStoreAppPushToken(current)).ok || current === saved) {
        return;
      }

      await environment.saveToken(current);
      await removeStoreAppPushToken(saved);
    } catch {
      // Offline, or Expo is down.
    }
  }

  // Runs after `start` has settled, so it holds the switch busy itself: a switch-off in the middle
  // would otherwise be undone by the refresh.
  async function refreshWhenIdle(): Promise<void> {
    if (state.type !== "ready" || state.busy || !state.on) {
      return;
    }

    setReady({ busy: true });
    const held = await environment.savedToken().catch(() => undefined);
    if (held !== undefined) {
      await refreshToken(held);
    }
    setReady({ busy: false });
  }

  async function turnOn(): Promise<void> {
    if (state.type !== "ready" || state.busy) {
      return;
    }

    setReady({ busy: true });
    if (!(await sessionIsLoaded())) {
      setReady({ busy: false, failed: true });
      return;
    }

    let permission: NotificationPermissionState;
    try {
      permission = await environment.requestPermission();
    } catch {
      setReady({ busy: false, failed: true });
      return;
    }

    if (permission === "denied") {
      setState({ type: "blocked" });
      return;
    }
    if (permission === "default") {
      setReady({ busy: false });
      return;
    }

    const on = await registerToken();
    setReady({ on, busy: false, failed: !on });
  }

  // The phone keeps the token first, so a phone that fails to keep it never has the Worker pushing
  // to a token that switching off could not name. When the save fails, the Worker may still have
  // stored the token (a dropped response), so it is asked to forget it before the phone does.
  async function registerToken(): Promise<boolean> {
    let token: string;
    try {
      token = await environment.pushToken();
      await environment.saveToken(token);
    } catch {
      // No token to give: offline, or a device with no push.
      return false;
    }

    try {
      if ((await saveStoreAppPushToken(token)).ok) {
        return true;
      }
    } catch {
      // The request could not be made at all. The Worker may hold nothing, but asking it to forget is safe.
    }

    try {
      if ((await removeStoreAppPushToken(token)).ok) {
        await environment.forgetToken().catch(() => undefined);
      }
    } catch {
      // The phone keeps the token, so turning off can still name it.
    }

    return false;
  }

  // A phone that has blocked notifications since may still hold a token the Worker pushes to, so
  // a blocked switch also unregisters.
  async function turnOff(): Promise<boolean> {
    if (state.type === "unavailable" || state.type === "needs_install") {
      return true;
    }
    if (state.type === "ready" && state.busy) {
      return false;
    }

    setReady({ busy: true });
    const off = await unregisterToken();
    setReady({ on: !off, busy: false, failed: !off });

    return off;
  }

  // If the Worker is not told, the switch stays on: unlike a browser, an app that forgets its token
  // locally still receives pushes to it, and nothing would ever clear them. It waits for Clerk, as
  // `refreshToken` does: sent before, the request goes out as the anonymous device user, and the
  // Worker deletes only the tokens the requester owns, so a signed-in account would keep its pushes.
  async function unregisterToken(): Promise<boolean> {
    try {
      const saved = await environment.savedToken();
      if (saved !== undefined) {
        if (!(await sessionIsLoaded()) || !(await removeStoreAppPushToken(saved)).ok) {
          return false;
        }
        await environment.forgetToken();
      }

      return true;
    } catch {
      return false;
    }
  }

  async function forget(): Promise<void> {
    if (state.type === "unavailable") {
      return;
    }

    await environment.forgetToken();
    setReady({ on: false, busy: false });
  }

  return {
    start,
    turnOn,
    turnOff,
    forget,
    subscribe(listener) {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => state,
  };
}

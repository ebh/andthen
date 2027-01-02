import { fetchMe, isRefusedSession } from "../api/api";
import { createLatestRequest } from "../logic/latestRequest";
import type { UserNameLoad } from "../logic/userName";
import { onDeviceUserAdded } from "./account";
import { createKeptValue, dropKeptValues, onKeptValuesDropped, watchForDrop } from "./keptValue";
import { onSessionEnd } from "./sessionToken";
import { createStore, type Store } from "./store";

const LOADING: UserNameLoad = { type: "loading" };

/** The name as it was last loaded, for the next form that asks for it. */
export const keptName = createKeptValue<UserNameLoad>();

const nameSetListeners = new Set<(load: UserNameLoad) => void>();

/**
 * Call before sending a request that sets the default name, and what it returns once that has
 * worked, which shows the name here and on the pages under this one.
 */
export function keeperForDefaultName(): (displayName: string) => void {
  const isSameUser = watchForDrop();

  return (displayName) => {
    // A reply that arrives after a sign-out names the user who left.
    if (!isSameUser()) {
      return;
    }

    const load: UserNameLoad = { type: "loaded", displayName };
    keptName.keep(load);
    for (const listener of nameSetListeners) {
      listener(load);
    }
  };
}

export interface OwnNameStore extends Store<UserNameLoad> {
  /** Goes back to loading and fetches the name again. */
  reload: () => void;
}

/**
 * The user's default name, loaded when the form that shows it mounts, again each time
 * `onMayHaveChanged` says so, and after a device user is added to the account. The last two are in place.
 * When the session ends it is loaded afresh, for whoever is left.
 */
export function createOwnName(
  onMayHaveChanged: (listener: () => void) => () => void,
): OwnNameStore {
  const latest = createLatestRequest();

  const name = createStore(keptName.get() ?? LOADING, () => {
    fetchName();
    // Joining an account can give the user the account's name. Refetched in place, so a form on
    // screen doesn't flash back to loading.
    const stopAdded = onDeviceUserAdded(fetchName);
    const stopChanged = onMayHaveChanged(() => {
      name.update((load) => keptName.get() ?? (load.type === "failed" ? LOADING : load));
      fetchName();
    });
    nameSetListeners.add(showSet);
    const stopSessionEnd = onSessionEnd(reload);
    const stopDropped = onKeptValuesDropped(() => {
      latest.cancel();
      // No name is on screen, and one just refused would only be refused again.
      if (name.getSnapshot().type !== "failed") {
        reload();
      }
    });

    return () => {
      latest.cancel();
      nameSetListeners.delete(showSet);
      stopAdded();
      stopChanged();
      stopSessionEnd();
      stopDropped();
    };
  });

  function fetchName(): void {
    const isLatest = latest.start();

    void (async () => {
      const result = await fetchMe();
      // A reply that a newer request has overtaken is dropped.
      if (!isLatest()) {
        return;
      }

      if (result.ok) {
        const load: UserNameLoad = { type: "loaded", displayName: result.value.displayName };
        keptName.keep(load);
        name.update(() => load);
        return;
      }

      const { failure } = result;
      const isRefused = isRefusedSession(failure);
      // A name that can't be fetched again is still the name, unless its account is signed out.
      name.update((shown) =>
        shown.type === "loaded" && !isRefused ? shown : { type: "failed", failure },
      );
      if (isRefused) {
        dropKeptValues();
      }
    })();
  }

  function showSet(load: UserNameLoad): void {
    // An answer on its way may have been read before the name was set.
    latest.cancel();
    name.update(() => load);
  }

  function reload(): void {
    name.update(() => LOADING);
    fetchName();
  }

  return { subscribe: name.subscribe, getSnapshot: name.getSnapshot, reload };
}

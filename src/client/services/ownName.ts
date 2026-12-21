import { fetchMe } from "../api/api";
import { createLatestRequest } from "../logic/latestRequest";
import type { UserNameLoad } from "../logic/userName";
import { onDeviceUserAdded } from "./account";
import { createStore, type Store } from "./store";

const LOADING: UserNameLoad = { type: "loading" };

export interface OwnNameStore extends Store<UserNameLoad> {
  /** Goes back to loading and fetches the name again. */
  reload: () => void;
}

/**
 * The user's display name, loaded when the form that shows it mounts, again each time `onReturn`
 * says the reader came back, and in place after a device user is added to the account.
 */
export function createOwnName(onReturn: (listener: () => void) => () => void): OwnNameStore {
  const latest = createLatestRequest();

  const name = createStore(LOADING, () => {
    fetchName();
    // Joining an account can give the user the account's name. Refetched in place, so a form on
    // screen doesn't flash back to loading.
    const stopAdded = onDeviceUserAdded(fetchName);
    const stopReturn = onReturn(reload);

    return () => {
      latest.cancel();
      stopAdded();
      stopReturn();
    };
  });

  function fetchName(): void {
    const isLatest = latest.start();

    void (async () => {
      const result = await fetchMe();
      // A reply that a newer request has overtaken is dropped.
      if (isLatest()) {
        name.update(() =>
          result.ok
            ? { type: "loaded", displayName: result.value.displayName }
            : { type: "failed", failure: result.failure },
        );
      }
    })();
  }

  function reload(): void {
    name.update(() => LOADING);
    fetchName();
  }

  return { subscribe: name.subscribe, getSnapshot: name.getSnapshot, reload };
}

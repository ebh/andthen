import { useState, useSyncExternalStore } from "react";

import type { UserNameLoad } from "../logic/userName";
import { createOwnName } from "../services/ownName";

/**
 * Loads the user's display name when the form mounts and again on `reload`. A page that stays
 * mounted under another passes `onReturn`, which says when the reader comes back to it.
 */
export function useUserName(onReturn: (listener: () => void) => () => void = neverReturns): {
  load: UserNameLoad;
  reload: () => void;
} {
  const [name] = useState(() => createOwnName(onReturn));
  const load = useSyncExternalStore(name.subscribe, name.getSnapshot);

  return { load, reload: name.reload };
}

function neverReturns(): () => void {
  return () => undefined;
}

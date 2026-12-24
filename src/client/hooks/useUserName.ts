import { useState, useSyncExternalStore } from "react";

import type { UserNameLoad } from "../logic/userName";
import { createOwnName } from "../services/ownName";

/**
 * Loads the user's display name when the form mounts and again on `reload`. `onMayHaveChanged` says
 * when to check it in place, such as when the user can have been given a name elsewhere.
 */
export function useUserName(
  onMayHaveChanged: (listener: () => void) => () => void = neverChanges,
): {
  load: UserNameLoad;
  reload: () => void;
} {
  const [name] = useState(() => createOwnName(onMayHaveChanged));
  const load = useSyncExternalStore(name.subscribe, name.getSnapshot);

  return { load, reload: name.reload };
}

function neverChanges(): () => void {
  return () => undefined;
}

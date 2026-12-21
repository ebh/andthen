import { useState, useSyncExternalStore } from "react";

import { takeLeftStoryNote } from "../logic/leftStoryNote";
import { createStore } from "../services/store";

/** Whether the reader has just left a story: read when the page mounts and on each `onReturn`. */
export function useLeftStoryNote(onReturn: (listener: () => void) => () => void): boolean {
  const [note] = useState(() => {
    const store = createStore(takeLeftStoryNote(), () =>
      onReturn(() => {
        store.update(takeLeftStoryNote);
      }),
    );

    return store;
  });

  return useSyncExternalStore(note.subscribe, note.getSnapshot);
}

import { useState, useSyncExternalStore } from "react";

import {
  createMyStories,
  type MyStoriesEnvironment,
  type MyStoriesState,
  type MyStoriesStore,
} from "../services/myStories";
import { useBlocks } from "./useBlocks";

/**
 * Loads the first page of the stories this browser is in when the page mounts, again on `reload`,
 * and each time `onReturn` says the reader came back. `loadMore` appends the next page.
 */
export function useMyStories(
  onReturn: MyStoriesEnvironment["onReturn"],
): MyStoriesState & Pick<MyStoriesStore, "reload" | "loadMore"> {
  const { authorsSeen } = useBlocks();
  const [myStories] = useState(() => createMyStories({ authorsSeen, onReturn }));
  const state = useSyncExternalStore(myStories.subscribe, myStories.getSnapshot);

  return { ...state, reload: myStories.reload, loadMore: myStories.loadMore };
}

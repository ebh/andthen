import { useState, useSyncExternalStore } from "react";

import { createStory, type StoryLoad } from "../services/story";
import { useBlocks } from "./useBlocks";

/**
 * Loads a story, reloads it on demand and follows its live updates while the page shows it.
 * Mount it with `key={storyId}`: it starts from loading and does not reset when the ID changes.
 */
export function useStory(storyId: string): {
  load: StoryLoad;
  refetch: () => void;
  tryAgain: () => void;
} {
  const { authorsSeen } = useBlocks();
  const [story] = useState(() => createStory(storyId, authorsSeen));
  const load = useSyncExternalStore(story.subscribe, story.getSnapshot);

  return { load, refetch: story.refetch, tryAgain: story.tryAgain };
}

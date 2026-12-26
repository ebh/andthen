import { saveLastReadPassage, type ApiResult } from "../api/api";
import { onLeavingApp } from "../platform/platformLeavingApp";
import { onDataDeleted } from "./dataDeleted";
import { onSessionEnd } from "./sessionToken";

export interface LastReadPassage {
  /**
   * `storyPassageIds` is the story in order. With it, a passage before one that is still to be saved
   * is ignored. Leave it out for a passage that is known to be the last.
   */
  reach: (storyId: string, passageId: string, storyPassageIds?: readonly string[]) => void;
}

interface Environment {
  save: (storyId: string, passageId: string) => Promise<ApiResult<null>>;
  onLeavingApp: (listener: () => void) => void;
  onSessionEnd: (listener: () => void) => void;
  onDataDeleted: (listener: () => void) => void;
}

export const SAVE_AFTER_MS = 2000;

/**
 * Saves how far the reader has read, at most once in `SAVE_AFTER_MS` while they scroll, and at once
 * when they leave the app. A save that fails is not shown: the next passage they reach, or leaving
 * the app, tries again.
 */
export function createLastReadPassage(environment: Environment): LastReadPassage {
  const unsaved = new Map<string, string>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const saveAll = (): void => {
    clearTimeout(timer);
    timer = undefined;
    for (const [storyId, passageId] of unsaved) {
      void save(storyId, passageId);
    }
  };

  const save = async (storyId: string, passageId: string): Promise<void> => {
    const result = await environment.save(storyId, passageId);
    if (result.ok && unsaved.get(storyId) === passageId) {
      unsaved.delete(storyId);
    }
  };

  environment.onLeavingApp(saveAll);
  const dropUnsaved = (): void => {
    clearTimeout(timer);
    timer = undefined;
    unsaved.clear();
  };
  environment.onSessionEnd(dropUnsaved);
  environment.onDataDeleted(dropUnsaved);

  return {
    reach(storyId, passageId, storyPassageIds) {
      const furthest = unsaved.get(storyId);
      if (furthest !== undefined && isBefore(passageId, furthest, storyPassageIds)) {
        return;
      }

      unsaved.set(storyId, passageId);
      timer ??= setTimeout(saveAll, SAVE_AFTER_MS);
    },
  };
}

// A story read before `furthest` was added does not list it, and `furthest` is still the later one.
function isBefore(
  passageId: string,
  furthest: string,
  storyPassageIds: readonly string[] | undefined,
): boolean {
  if (storyPassageIds === undefined) {
    return false;
  }
  const furthestIndex = storyPassageIds.indexOf(furthest);

  return furthestIndex === -1 || storyPassageIds.indexOf(passageId) < furthestIndex;
}

export const lastReadPassage = createLastReadPassage({
  save: saveLastReadPassage,
  onLeavingApp,
  onSessionEnd,
  onDataDeleted,
});

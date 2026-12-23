import {
  createContext,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import {
  blockIdFor,
  blocksAnswered,
  type BlockAction,
  type BlockChange,
  type BlocksStatus,
} from "../logic/blocks";
import { createBlockList } from "../services/blockList";

export interface BlocksValue {
  /** Until it is `ready`, who is blocked is unknown, so a page must not show other people's text. */
  status: BlocksStatus;
  /** The ID of the user's block on `userId`, or null. */
  blockIdFor: (userId: string) => string | null;
  /**
   * Whether the list was fetched after the page first showed this author. A merge can change a
   * blocked author's user ID, so a list fetched before the page saw the ID may not name them.
   */
  vouchesFor: (userId: string) => boolean;
  /** Says which authors a page is about to show, as their text arrives. It fetches the list again for any it has not seen. */
  authorsSeen: (userIds: readonly string[]) => void;
  /**
   * Blocks or unblocks the user, then reloads the list, and says how it went. Ignored while
   * another change is out, and for an unblock of a user the list holds no block on.
   */
  change: (action: BlockAction, userId: string) => Promise<BlockChange>;
  /** Loads the list again after it failed. Ignored while a retry is out. */
  tryAgain: () => void;
  /** Whether an answer about the list is on its way, as `status` keeps `failed` until one arrives. */
  reloading: boolean;
  /** Whether a retry is out. */
  retrying: boolean;
  /** What is in flight, such as "Blocking…", until the list has reloaded; else null. */
  working: string | null;
  /** Why the last change failed, or null. Cleared by the next attempt. */
  error: string | null;
}

export const BlocksContext = createContext<BlocksValue | null>(null);

/**
 * Holds the user's one list of blocks for the whole app. Mount it once, above every page: a
 * block names a user, and every story shows that user's passages the same way.
 */
export function BlocksProvider({ children }: { children: ReactNode }) {
  const [list] = useState(createBlockList);
  const state = useSyncExternalStore(list.subscribe, list.getSnapshot);

  const value = useMemo<BlocksValue>(
    () => ({
      status: state.load.status,
      blockIdFor: (userId) => blockIdFor(state.load.blocks, userId),
      vouchesFor: (userId) => state.vouched.has(userId),
      authorsSeen: list.authorsSeen,
      change: list.change,
      tryAgain: list.tryAgain,
      reloading: state.reloading,
      retrying: state.retrying,
      working: state.working,
      error: state.error,
    }),
    [state, list],
  );

  return <BlocksContext.Provider value={value}>{children}</BlocksContext.Provider>;
}

/** The user's blocks. Throws outside a `BlocksProvider`, because a page that guessed would show a blocked author's text. */
export function useBlocks(): BlocksValue {
  const value = useContext(BlocksContext);
  if (value === null) {
    throw new Error("useBlocks needs a BlocksProvider above it");
  }

  return value;
}

/**
 * Whether the page may open, by `blocksAnswered`. Stays true once true: a page that closed again
 * would take a half-written passage with it. Pass null while the authors are not known.
 */
export function useBlocksAnswered(otherAuthorIds: readonly string[] | null): boolean {
  const blocks = useBlocks();
  const [answered, setAnswered] = useState(false);
  const answeredNow =
    answered || (otherAuthorIds !== null && blocksAnswered(blocks, otherAuthorIds));
  if (answeredNow !== answered) {
    setAnswered(true);
  }

  return answeredNow;
}

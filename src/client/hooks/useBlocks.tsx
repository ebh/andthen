import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { onDeviceUserAdded, onSignedOut } from "../services/account";
import { blockUser, listBlocks, unblockUser } from "../api/api";
import {
  BLOCKS_LOADING,
  blockIdFor,
  blockRequest,
  nextBlocksLoad,
  unvouchedAuthors,
  type BlockAction,
  type BlocksLoad,
  type BlocksStatus,
} from "../logic/blocks";
import { describeBlockFailure, describeBlockProgress } from "../logic/blockMessages";
import { createLatestRequest } from "../logic/latestRequest";
import { onSignedIn } from "../services/sessionToken";

export interface BlocksValue {
  /** Until it is `ready`, who is blocked is unknown, so a page must show other people's passages obscured. */
  status: BlocksStatus;
  /** The ID of the user's block on `userId`, or null. */
  blockIdFor: (userId: string) => string | null;
  /**
   * Whether the list was fetched after the page first showed this author. A merge can change a
   * blocked author's user ID, so a list fetched before the page saw the ID may not name them.
   */
  vouchesFor: (userId: string) => boolean;
  /** Tells the provider which authors a page shows. It fetches the list again for any it has not seen. */
  authorsSeen: (userIds: readonly string[]) => void;
  /**
   * Blocks or unblocks the user, then reloads the list. Ignored while another change is out, and
   * for an unblock of a user the list holds no block on.
   */
  change: (action: BlockAction, userId: string) => void;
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
  const [load, setLoad] = useState<BlocksLoad>(BLOCKS_LOADING);
  const [working, setWorking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [latest] = useState(createLatestRequest);
  const [vouched, setVouched] = useState<ReadonlySet<string>>(new Set());
  const changing = useRef(false);
  const reloadQueued = useRef(false);
  const seen = useRef(new Set<string>());
  const vouchedRef = useRef<ReadonlySet<string>>(vouched);

  const reload = useCallback((): Promise<void> => {
    const isLatest = latest.start();
    // Only authors shown before the request went out can be vouched for by its reply.
    const shownBefore = new Set(seen.current);

    return (async () => {
      const result = await listBlocks();
      if (isLatest()) {
        setLoad((previous) => nextBlocksLoad(previous, result));
        if (result.ok) {
          vouchedRef.current = shownBefore;
          setVouched(shownBefore);
        }
      }
    })();
  }, [latest]);

  // Every page effect of one commit reports its authors before this runs, so they share a fetch.
  const reloadSoon = useCallback((): void => {
    if (reloadQueued.current) {
      return;
    }

    reloadQueued.current = true;
    queueMicrotask(() => {
      reloadQueued.current = false;
      void reload();
    });
  }, [reload]);

  const authorsSeen = useCallback(
    (userIds: readonly string[]): void => {
      const needsFetch = unvouchedAuthors(vouchedRef.current, userIds).length > 0;
      for (const userId of userIds) {
        seen.current.add(userId);
      }
      if (needsFetch) {
        reloadSoon();
      }
    },
    [reloadSoon],
  );

  // Dropped with the list, so the page fails closed until a list fetched afterwards arrives.
  const dropList = useCallback((): void => {
    setLoad(BLOCKS_LOADING);
    vouchedRef.current = new Set();
    setVouched(vouchedRef.current);
  }, []);

  useEffect(() => {
    reloadSoon();

    return () => {
      latest.cancel();
    };
  }, [latest, reloadSoon]);

  // Joining an account merges the device user's blocks into the account's.
  useEffect(
    () =>
      onDeviceUserAdded(() => {
        void reload();
      }),
    [reload],
  );

  // The previous account's blocks must not outlive it: drop them at once, so the page fails
  // closed, then load the list of the anonymous user this browser now is.
  useEffect(
    () =>
      onSignedOut(() => {
        dropList();
        void reload();
      }),
    [dropList, reload],
  );

  // A sign-in makes the list the anonymous user's. Drop it, so the page fails closed, and wait
  // for the merge to reload it: a list fetched now would lack the device user's blocks.
  useEffect(() => onSignedIn(dropList), [dropList]);

  const change = useCallback(
    (action: BlockAction, userId: string): void => {
      const request = blockRequest(action, load.blocks, userId, { blockUser, unblockUser });
      if (changing.current || request === null) {
        return;
      }

      changing.current = true;
      setWorking(describeBlockProgress(action));
      setError(null);
      void (async () => {
        const result = await request();
        if (result.ok) {
          await reload();
        } else {
          setError(describeBlockFailure(action, result.failure));
        }
        changing.current = false;
        setWorking(null);
      })();
    },
    [load.blocks, reload],
  );

  const value = useMemo<BlocksValue>(
    () => ({
      status: load.status,
      blockIdFor: (userId) => blockIdFor(load.blocks, userId),
      vouchesFor: (userId) => vouched.has(userId),
      authorsSeen,
      change,
      working,
      error,
    }),
    [load, vouched, working, error, change, authorsSeen],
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

/** Reports the authors a page shows, so the list is fetched again if it predates seeing one. */
export function useAuthorsSeen(
  blocks: Pick<BlocksValue, "authorsSeen">,
  authorIds: readonly string[],
): void {
  const { authorsSeen } = blocks;
  // The spread is a fresh array, so sorting it in place changes nothing else. Hermes has no toSorted.
  // TODO(#360): a systematic answer to built-ins Hermes lacks may replace this workaround.
  // oxlint-disable-next-line unicorn/no-array-sort
  const key = [...new Set(authorIds)].sort().join(",");

  useEffect(() => {
    authorsSeen(key === "" ? [] : key.split(","));
  }, [authorsSeen, key]);
}

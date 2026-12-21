import { blockUser, listBlocks, unblockUser } from "../api/api";
import {
  BLOCKS_LOADING,
  blockRequest,
  nextBlocksLoad,
  unvouchedAuthors,
  type BlockAction,
  type BlocksLoad,
} from "../logic/blocks";
import { describeBlockFailure, describeBlockProgress } from "../logic/blockMessages";
import { createLatestRequest } from "../logic/latestRequest";
import { onDeviceUserAdded, onSignedOut } from "./account";
import { onSignedIn } from "./sessionToken";
import { createStore, type Store } from "./store";

export interface BlockListState {
  load: BlocksLoad;
  /** The authors shown before the request for the current list went out. */
  vouched: ReadonlySet<string>;
  /** What is in flight, such as "Blocking…", until the list has reloaded; else null. */
  working: string | null;
  /** Why the last change failed, or null. Cleared by the next attempt. */
  error: string | null;
}

export interface BlockList extends Store<BlockListState> {
  /** Says which authors a page is about to show. Fetches the list again for any it has not seen. */
  authorsSeen: (userIds: readonly string[]) => void;
  /**
   * Blocks or unblocks the user, then reloads the list. Ignored while another change is out, and
   * for an unblock of a user the list holds no block on.
   */
  change: (action: BlockAction, userId: string) => void;
}

const NOBODY: ReadonlySet<string> = new Set();

/** The user's list of blocks, loaded while the app shows and kept in step with the account. */
export function createBlockList(): BlockList {
  const latest = createLatestRequest();
  const seen = new Set<string>();
  let reloadQueued = false;
  let changing = false;

  const list = createStore<BlockListState>(
    { load: BLOCKS_LOADING, vouched: NOBODY, working: null, error: null },
    () => {
      reloadSoon();
      const stops = [
        // Joining an account merges the device user's blocks into the account's.
        onDeviceUserAdded(() => {
          void reload();
        }),
        // The previous account's blocks must not outlive it: drop them at once, so the page fails
        // closed, then load the list of the anonymous user this browser now is.
        onSignedOut(() => {
          dropList();
          void reload();
        }),
        // A sign-in makes the list the anonymous user's. Drop it, so the page fails closed, and
        // wait for the merge to reload it: a list fetched now would lack the device user's blocks.
        onSignedIn(dropList),
      ];

      return () => {
        latest.cancel();
        for (const stop of stops) {
          stop();
        }
      };
    },
  );

  async function reload(): Promise<void> {
    const isLatest = latest.start();
    // Only authors shown before the request went out can be vouched for by its reply.
    const shownBefore = new Set(seen);
    const result = await listBlocks();
    if (isLatest()) {
      list.update((state) => ({
        ...state,
        load: nextBlocksLoad(state.load, result),
        vouched: result.ok ? shownBefore : state.vouched,
      }));
    }
  }

  // Replies that arrive together report their authors before this runs, so they share a fetch.
  function reloadSoon(): void {
    if (reloadQueued) {
      return;
    }

    reloadQueued = true;
    queueMicrotask(() => {
      reloadQueued = false;
      void reload();
    });
  }

  // Dropped with the list, so the page fails closed until a list fetched afterwards arrives.
  function dropList(): void {
    list.update((state) => ({ ...state, load: BLOCKS_LOADING, vouched: NOBODY }));
  }

  return {
    subscribe: list.subscribe,
    getSnapshot: list.getSnapshot,
    authorsSeen(userIds) {
      const needsFetch = unvouchedAuthors(list.getSnapshot().vouched, userIds).length > 0;
      for (const userId of userIds) {
        seen.add(userId);
      }
      if (needsFetch) {
        reloadSoon();
      }
    },
    change(action, userId) {
      const { blocks } = list.getSnapshot().load;
      const request = blockRequest(action, blocks, userId, { blockUser, unblockUser });
      if (changing || request === null) {
        return;
      }

      changing = true;
      list.update((state) => ({ ...state, working: describeBlockProgress(action), error: null }));
      void (async () => {
        const result = await request();
        if (result.ok) {
          await reload();
        } else {
          const error = describeBlockFailure(action, result.failure);
          list.update((state) => ({ ...state, error }));
        }
        changing = false;
        list.update((state) => ({ ...state, working: null }));
      })();
    },
  };
}

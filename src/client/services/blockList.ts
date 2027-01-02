import { blockUser, listBlocks, unblockUser } from "../api/api";
import {
  BLOCKS_LOADING,
  blockRequest,
  nextBlocksLoad,
  unvouchedAuthors,
  type BlockAction,
  type BlockChange,
  type BlocksLoad,
} from "../logic/blocks";
import { describeBlockFailure, describeBlockProgress } from "../logic/blockMessages";
import { createLatestRequest } from "../logic/latestRequest";
import {
  addDeviceUserToAccount,
  awaitsDeviceUser,
  onDeviceUserAddFailed,
  onDeviceUserAdded,
} from "./account";
import { onDataDeleted } from "./dataDeleted";
import { resultWithin } from "./requestLimit";
import { onSessionChange, sessionIsLoaded } from "./sessionToken";
import { createStore, type Store } from "./store";
import { onUserChanged } from "./userChanged";

export interface BlockListState {
  load: BlocksLoad;
  /** The authors shown before the request for the current list went out. */
  vouched: ReadonlySet<string>;
  /** Whether an answer about the list is on its way, as `status` keeps `failed` until one arrives. */
  reloading: boolean;
  retrying: boolean;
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
  change: (action: BlockAction, userId: string) => Promise<BlockChange>;
  /** Loads the list again after it failed. Ignored while a retry is out. */
  tryAgain: () => void;
}

export const BLOCKS_WAIT_LIMIT_MS = 10_000;

const NOBODY: ReadonlySet<string> = new Set();

/** The user's list of blocks, loaded while the app shows and kept in step with the account. */
export function createBlockList(): BlockList {
  const latest = createLatestRequest();
  const seen = new Set<string>();
  let reloadQueued = false;
  let changing = false;
  let lastReload = Promise.resolve();

  const list = createStore<BlockListState>(
    {
      load: BLOCKS_LOADING,
      vouched: NOBODY,
      reloading: true,
      retrying: false,
      working: null,
      error: null,
    },
    () => {
      reloadSoon();
      const stops = [
        onDeviceUserAdded(startReload),
        // Another user's blocks must not outlive their session.
        onSessionChange(() => {
          dropList();
          startReload();
        }),
        onDataDeleted(() => {
          dropList();
          startReload();
        }),
        onUserChanged(() => {
          dropList();
          startReload();
        }),
        onDeviceUserAddFailed(() => {
          if (awaitsDeviceUser()) {
            fail();
          }
        }),
      ];

      return () => {
        latest.cancel();
        for (const stop of stops) {
          stop();
        }
      };
    },
  );

  function startReload(): void {
    lastReload = reload();
  }

  // The account's list lacks the blocks made on this device until the merge, so loading it sooner would
  // show a blocked author's text. The merge starts a reload once it succeeds.
  async function reload(): Promise<void> {
    const isLatest = latest.start();
    await sessionIsLoaded();
    if (!isLatest() || awaitsDeviceUser()) {
      return;
    }

    // Only authors shown before the request went out can be vouched for by its reply.
    const shownBefore = new Set(seen);
    const result = await resultWithin(BLOCKS_WAIT_LIMIT_MS, listBlocks());
    if (isLatest()) {
      list.update((state) => ({
        ...state,
        load: nextBlocksLoad(state.load, result),
        vouched: result.ok ? shownBefore : state.vouched,
        reloading: false,
        retrying: false,
      }));
    }
  }

  function fail(): void {
    list.update((state) => ({
      ...state,
      load: { ...state.load, status: "failed" },
      reloading: false,
      retrying: false,
    }));
  }

  async function reloadOrMerge(): Promise<void> {
    if (awaitsDeviceUser()) {
      await addDeviceUserToAccount();
    } else {
      startReload();
    }
    await lastReload;
  }

  // Replies that arrive together report their authors before this runs, so they share a fetch.
  function reloadSoon(): void {
    if (reloadQueued) {
      return;
    }

    reloadQueued = true;
    queueMicrotask(() => {
      reloadQueued = false;
      startReload();
    });
  }

  // The page fails closed until a list fetched afterwards arrives. A reply already on its way
  // describes the user this browser no longer is.
  function dropList(): void {
    latest.cancel();
    list.update((state) => ({
      ...state,
      load: BLOCKS_LOADING,
      vouched: NOBODY,
      reloading: true,
      retrying: false,
    }));
  }

  return {
    subscribe: list.subscribe,
    getSnapshot: list.getSnapshot,
    authorsSeen(userIds) {
      const needsFetch = unvouchedAuthors(list.getSnapshot().vouched, userIds).length > 0;
      for (const userId of userIds) {
        seen.add(userId);
      }
      if (needsFetch && !awaitsDeviceUser()) {
        list.update((state) => ({ ...state, reloading: true }));
        reloadSoon();
      }
    },
    async change(action, userId) {
      const { blocks } = list.getSnapshot().load;
      const request = blockRequest(action, blocks, userId, { blockUser, unblockUser });
      if (changing || request === null) {
        return { type: "ignored" };
      }

      changing = true;
      list.update((state) => ({ ...state, working: describeBlockProgress(action), error: null }));
      const result = await request();
      let outcome: BlockChange = { type: "done" };
      if (result.ok) {
        await reloadOrMerge();
      } else {
        const error = describeBlockFailure(action, result.failure);
        list.update((state) => ({ ...state, error }));
        outcome = { type: "failed", error };
      }
      changing = false;
      list.update((state) => ({ ...state, working: null }));

      return outcome;
    },
    tryAgain() {
      if (list.getSnapshot().retrying) {
        return;
      }

      list.update((state) => ({ ...state, reloading: true, retrying: true }));
      void reloadOrMerge();
    },
  };
}

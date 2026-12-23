import type { StorySummary } from "../../shared/api";
import { listMyStories, type ApiFailure } from "../api/api";
import { whenAuthorsChange } from "../logic/changedAuthors";
import { createLatestRequest } from "../logic/latestRequest";
import { withPageAppended } from "../logic/withPageAppended";
import { onDeviceUserAdded } from "./account";
import { onSessionEnd } from "./sessionToken";
import { createStore, type Store } from "./store";

export type MyStoriesLoad =
  | { type: "loading" }
  | {
      type: "loaded";
      stories: StorySummary[];
      /** Where the next page starts; null when the list is complete. */
      nextCursor: string | null;
    }
  | { type: "failed"; failure: ApiFailure };

/** How the request for the next page stands. */
export type MoreStoriesStatus = "idle" | "loading" | "failed";

export interface MyStoriesState {
  load: MyStoriesLoad;
  moreStatus: MoreStoriesStatus;
}

export interface MyStoriesStore extends Store<MyStoriesState> {
  /** Goes back to loading and fetches the first page. */
  reload: () => void;
  /** Appends the next page. Ignored while one is on its way, and when the list is complete. */
  loadMore: () => void;
}

export interface MyStoriesEnvironment {
  /** Hears whose openings a reply brings before the page can show them. */
  authorsSeen: (userIds: readonly string[]) => void;
  /** Calls the listener when the reader comes back to the page, whose list may be out of date. */
  onReturn: (listener: () => void) => () => void;
}

const LOADING: MyStoriesState = { load: { type: "loading" }, moreStatus: "idle" };

/** The stories this browser is in. The first page loads when the page that shows them mounts. */
export function createMyStories({ authorsSeen, onReturn }: MyStoriesEnvironment): MyStoriesStore {
  const latest = createLatestRequest();
  let authorsShown = whenAuthorsChange(authorsSeen);

  const store = createStore(LOADING, () => {
    authorsShown = whenAuthorsChange(authorsSeen);
    // The page that asked for more has gone, and its reply was dropped.
    endLoadingMore();
    fetchFirstPage();
    // Joining an account can add stories from its other devices. Refetched in place, so a list on
    // screen doesn't flash back to loading.
    const stopAdded = onDeviceUserAdded(() => {
      // The refetch overtakes a page in flight, which is then dropped, so nothing else would end its "loading".
      endLoadingMore();
      fetchFirstPage();
    });
    const stopReturn = onReturn(reload);
    const stopSessionEnd = onSessionEnd(reload);

    return () => {
      latest.cancel();
      stopAdded();
      stopReturn();
      stopSessionEnd();
    };
  });

  function endLoadingMore(): void {
    store.update((state) =>
      state.moreStatus === "idle" ? state : { ...state, moreStatus: "idle" },
    );
  }

  function show(state: MyStoriesState): void {
    authorsShown(state.load.type === "loaded" ? otherOpeningAuthors(state.load.stories) : []);
    store.update(() => state);
  }

  function fetchFirstPage(): void {
    const isLatest = latest.start();

    void (async () => {
      const result = await listMyStories();
      // A reply that a newer request has overtaken is dropped.
      if (!isLatest()) {
        return;
      }

      const load: MyStoriesLoad = result.ok
        ? { type: "loaded", ...result.value }
        : { type: "failed", failure: result.failure };
      show({ ...store.getSnapshot(), load });
    })();
  }

  function reload(): void {
    show(LOADING);
    fetchFirstPage();
  }

  function loadMore(): void {
    const { load, moreStatus } = store.getSnapshot();
    if (load.type !== "loaded" || load.nextCursor === null || moreStatus === "loading") {
      return;
    }

    const { nextCursor, stories } = load;
    // A first-page request that starts meanwhile replaces the list, so this page is dropped.
    const isLatest = latest.join();
    store.update((state) => ({ ...state, moreStatus: "loading" }));
    void (async () => {
      const result = await listMyStories(nextCursor);
      if (!isLatest()) {
        return;
      }

      if (!result.ok) {
        store.update((state) => ({ ...state, moreStatus: "failed" }));
        return;
      }

      const page = result.value;
      show({
        load: {
          type: "loaded",
          stories: withPageAppended(stories, page.stories),
          nextCursor: page.nextCursor,
        },
        moreStatus: "idle",
      });
    })();
  }

  return { subscribe: store.subscribe, getSnapshot: store.getSnapshot, reload, loadMore };
}

/** The user IDs of everyone but the reader who wrote one of these openings. */
export function otherOpeningAuthors(stories: readonly StorySummary[]): string[] {
  return stories
    .filter(({ openingIsMine }) => openingIsMine !== true)
    .map(({ openingAuthorId }) => openingAuthorId)
    .filter((authorId) => authorId !== undefined);
}

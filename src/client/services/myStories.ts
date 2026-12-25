import type { StorySummary } from "../../shared/api";
import { MY_STORIES_DEFAULT_LIMIT, MY_STORIES_MAX_LIMIT } from "../../shared/validation";
import { isRefusedSession, listMyStories, type ApiFailure, type ApiResult } from "../api/api";
import { whenAuthorsChange } from "../logic/changedAuthors";
import { createLatestRequest } from "../logic/latestRequest";
import { withPageAppended } from "../logic/withPageAppended";
import { onDeviceUserAdded } from "./account";
import { onSessionEnd } from "./sessionToken";
import { createKeptValue, dropKeptValues, onKeptValuesDropped } from "./keptValue";
import { createLoadRetry, mayPass } from "./loadRetry";
import { STORY_WAIT_LIMIT_MS, resultWithin } from "./requestLimit";
import { createStore, type Store } from "./store";
import { onStoryStarted } from "./storyStart";

export interface LoadedStories {
  type: "loaded";
  stories: StorySummary[];
  /** Where the next page starts; null when the list is complete. */
  nextCursor: string | null;
}

export type MyStoriesLoad =
  | { type: "loading" }
  | LoadedStories
  | { type: "failed"; failure: ApiFailure };

/**
 * How the last try to fetch the list again in place went. After one that failed the list shown is an
 * older one, and `retrying` says that another try will come by itself.
 */
export type RefreshStatus = "ok" | "retrying" | "failed";

/** How the request for the next page stands. */
export type MoreStoriesStatus = "idle" | "loading" | "failed";

export interface MyStoriesState {
  load: MyStoriesLoad;
  moreStatus: MoreStoriesStatus;
  refresh: RefreshStatus;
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

const LOADING: MyStoriesState = {
  load: { type: "loading" },
  moreStatus: "idle",
  refresh: "ok",
};

/** The list as it was last loaded, for the next page that shows it. */
export const keptStories = createKeptValue<LoadedStories>();

/**
 * The stories this browser is in. The first page loads when the page that shows them mounts. Until
 * then a page that opens again shows what the last one held.
 */
export function createMyStories({ authorsSeen, onReturn }: MyStoriesEnvironment): MyStoriesStore {
  const latest = createLatestRequest();
  let authorsShown = whenAuthorsChange(authorsSeen);
  let fetched = Promise.resolve();
  const retry = createLoadRetry(refresh);
  let lastKept = keptStories.get();

  const store = createStore(keptState() ?? LOADING, () => {
    authorsShown = whenAuthorsChange(authorsSeen);
    // The page that asked for more has gone, and its reply was dropped.
    store.update((state) =>
      state.moreStatus === "idle" ? state : { ...state, moreStatus: "idle" },
    );
    refresh();
    // Joining an account can add stories from its other devices, and a story that covered the page
    // may have changed whose turn it is.
    const stopAdded = onDeviceUserAdded(refresh);
    // A story can start after its writer has come back here, which is before it is in the list.
    const stopStarted = onStoryStarted(refresh);
    const stopReturn = onReturn(() => {
      if (store.getSnapshot().load.type === "failed") {
        reload();
      } else {
        refresh();
      }
    });
    const stopSessionEnd = onSessionEnd(reload);
    const stopDropped = onKeptValuesDropped(() => {
      latest.cancel();
      // Nothing of the account is on screen, and a list just refused would only be refused again.
      if (store.getSnapshot().load.type !== "failed") {
        reload();
      }
    });

    return () => {
      latest.cancel();
      retry.cancel();
      stopAdded();
      stopStarted();
      stopReturn();
      stopSessionEnd();
      stopDropped();
    };
  });

  function show(state: MyStoriesState): void {
    authorsShown(state.load.type === "loaded" ? otherOpeningAuthors(state.load.stories) : []);
    store.update(() => state);
  }

  function keep(list: LoadedStories): void {
    lastKept = list;
    keptStories.keep(list);
  }

  /** Whether a story that covers this page has changed the kept list since this page last had it. */
  function storyHasChangedList(): boolean {
    const kept = keptStories.get();

    return kept !== null && kept !== lastKept;
  }

  function takeKeptList(): void {
    const kept = keptStories.get();
    if (kept !== null && storyHasChangedList()) {
      lastKept = kept;
      show({ ...store.getSnapshot(), load: kept });
    }
  }

  /**
   * Fetches the list again in place, so one on screen doesn't flash back to loading. Pages the reader
   * has asked for stay, as a list that shrank would lose their place in it.
   */
  function refresh(): void {
    retry.cancel();
    takeKeptList();
    const isLatest = latest.start();
    const { load: shown, moreStatus } = store.getSnapshot();
    // A page on its way is dropped, so this brings it instead.
    const bringsMore = moreStatus === "loading";
    const atLeast = shown.type === "loaded" ? shown.stories.length + (bringsMore ? 1 : 0) : 0;

    fetched = (async () => {
      const result = await listAtLeast(atLeast);
      // A reply that a newer request has overtaken is dropped.
      if (!isLatest()) {
        return;
      }

      const state = store.getSnapshot();
      if (result.ok) {
        retry.reset();
        // The reply was sent for before that change, so it could undo it.
        if (storyHasChangedList()) {
          refresh();
          return;
        }

        const load: LoadedStories = { type: "loaded", ...result.value };
        keep(load);
        show({
          load,
          moreStatus: bringsMore ? "idle" : state.moreStatus,
          refresh: "ok",
        });
      } else if (isRefusedSession(result.failure)) {
        show({ ...LOADING, load: { type: "failed", failure: result.failure } });
        dropKeptValues();
      } else if (state.load.type === "loaded") {
        // An old list is better than none.
        retry.after(result.failure);
        show({
          ...state,
          moreStatus: bringsMore ? "failed" : state.moreStatus,
          refresh: mayPass(result.failure) ? "retrying" : "failed",
        });
      } else {
        show({ ...state, load: { type: "failed", failure: result.failure } });
      }
    })();
  }

  function reload(): void {
    show(LOADING);
    refresh();
  }

  function loadMore(): void {
    const { load, moreStatus } = store.getSnapshot();
    if (load.type !== "loaded" || load.nextCursor === null || moreStatus === "loading") {
      return;
    }

    // A first-page request that starts meanwhile replaces the list, so this page is dropped.
    const isLatest = latest.join();
    store.update((state) => ({ ...state, moreStatus: "loading" }));
    void (async () => {
      // One already on its way brings a new list, and the page after that one is the one to add.
      await fetched;
      const { load: shown } = store.getSnapshot();
      if (!isLatest()) {
        return;
      }
      if (shown.type !== "loaded" || shown.nextCursor === null) {
        store.update((state) => ({ ...state, moreStatus: "idle" }));

        return;
      }

      const { nextCursor, stories } = shown;
      const result = await resultWithin(STORY_WAIT_LIMIT_MS, listMyStories(nextCursor));
      if (!isLatest()) {
        return;
      }

      if (!result.ok) {
        store.update((state) => ({ ...state, moreStatus: "failed" }));
        return;
      }

      if (storyHasChangedList()) {
        refresh();
        return;
      }

      const page = result.value;
      const longer: LoadedStories = {
        type: "loaded",
        stories: withPageAppended(stories, page.stories),
        nextCursor: page.nextCursor,
      };
      keep(longer);
      show({ ...store.getSnapshot(), load: longer, moreStatus: "idle" });
    })();
  }

  return { subscribe: store.subscribe, getSnapshot: store.getSnapshot, reload, loadMore };
}

interface StoriesPage {
  stories: StorySummary[];
  nextCursor: string | null;
}

/** The first page, and as many after it as it takes to list `count` stories, if there are that many. */
async function listAtLeast(count: number, before?: StoriesPage): Promise<ApiResult<StoriesPage>> {
  const result = await resultWithin(
    STORY_WAIT_LIMIT_MS,
    listMyStories(
      before?.nextCursor ?? undefined,
      count > MY_STORIES_DEFAULT_LIMIT ? MY_STORIES_MAX_LIMIT : undefined,
    ),
  );
  if (!result.ok) {
    return result;
  }

  const { stories: page, nextCursor } = result.value;
  const listed = { stories: withPageAppended(before?.stories ?? [], page), nextCursor };

  return nextCursor === null || listed.stories.length >= count
    ? { ok: true, value: listed }
    : listAtLeast(count, listed);
}

function keptState(): MyStoriesState | null {
  const kept = keptStories.get();

  return kept === null ? null : { load: kept, moreStatus: "idle", refresh: "ok" };
}

/** The user IDs of everyone but the reader who wrote one of these openings. */
export function otherOpeningAuthors(stories: readonly StorySummary[]): string[] {
  return stories
    .filter(
      ({ openingIsMine, openingRemoved }) => openingIsMine !== true && openingRemoved !== true,
    )
    .map(({ openingAuthorId }) => openingAuthorId)
    .filter((authorId) => authorId !== undefined);
}

import type { StoryView } from "../../shared/api";
import { fetchStory, type ApiFailure, type ApiResult } from "../api/api";
import { whenAuthorsChange } from "../logic/changedAuthors";
import { createLatestRequest } from "../logic/latestRequest";
import { drafts } from "./drafts";
import { onSessionEnd } from "./sessionToken";
import { createStore, type Store } from "./store";
import { startStoryLive, type StoryLive } from "./storyLive";

export type StoryLoad =
  | { type: "loading" }
  | { type: "loaded"; view: StoryView; refreshFailed: boolean }
  // The story exists but this browser hasn't joined it.
  | { type: "not_joined" }
  | { type: "not_found" }
  // This browser was in the story and left it.
  | {
      type: "left";
      /** Who the reader was in the story. An older Worker does not say. */
      participantId: string | undefined;
      displayName: string;
      opening: string;
      openingAuthorId: string | undefined;
      openingIsMine: boolean;
    }
  | { type: "failed"; failure: ApiFailure };

const LOADING: StoryLoad = { type: "loading" };

export interface StoryStore extends Store<StoryLoad> {
  /** Loads the story again. Does nothing once the page has gone. */
  refetch: () => void;
}

/**
 * One story, loaded when its page mounts and kept up to date while the page shows it. The live
 * socket is open only while the story is loaded, because only a participant may listen.
 *
 * `authorsSeen` hears whose text a reply brings before the page can show it, so the list of
 * blocks is fetched again for an author it may not know. It hears nothing while the authors stay
 * the same: after a sign-in the list must wait for the merge, and a refetch would load it early.
 * A reply that a newer request has overtaken is dropped.
 */
export function createStory(
  storyId: string,
  authorsSeen: (userIds: readonly string[]) => void,
): StoryStore {
  const latest = createLatestRequest();
  let live: StoryLive | null = null;
  let open = false;
  let authorsShown = whenAuthorsChange(authorsSeen);

  const stopLive = (): void => {
    live?.stop();
    live = null;
  };

  const story = createStore(LOADING, () => {
    open = true;
    authorsShown = whenAuthorsChange(authorsSeen);
    refetch();
    const stopSessionEnd = onSessionEnd(() => {
      show(LOADING);
      refetch();
    });

    return () => {
      open = false;
      stopSessionEnd();
      latest.cancel();
      stopLive();
    };
  });

  function refetch(): void {
    // A send or a skip can finish after the writer has left the page.
    if (!open) {
      return;
    }

    const isLatest = latest.start();
    void (async () => {
      const result = await fetchStory(storyId);
      if (isLatest()) {
        show(nextLoad(story.getSnapshot(), result));
      }
    })();
  }

  function show(load: StoryLoad): void {
    authorsShown(otherAuthorsIn(load));
    if (load.type === "loaded") {
      const previous = story.getSnapshot();
      drafts.clearIfAdded(load.view, previous.type === "loaded" ? previous.view : null);
    }
    if (load.type === "left" && load.participantId !== undefined) {
      drafts.clear(load.participantId);
    }
    story.update(() => load);

    if (load.type !== "loaded") {
      stopLive();
    } else if (live === null) {
      live = startStoryLive(storyId, load.view.turn.endsAt, refetch);
    } else {
      live.setTurnEnd(load.view.turn.endsAt);
    }
  }

  return { subscribe: story.subscribe, getSnapshot: story.getSnapshot, refetch };
}

/** The user IDs of everyone but the reader whose text the page shows for this load. */
export function otherAuthorsIn(load: StoryLoad): string[] {
  if (load.type === "loaded") {
    const { me, participants, passages } = load.view;
    const myUserId = participants.find(({ id }) => id === me)?.userId;

    return passages.map(({ authorId }) => authorId).filter((authorId) => authorId !== myUserId);
  }

  return load.type === "left" && load.openingAuthorId !== undefined && !load.openingIsMine
    ? [load.openingAuthorId]
    : [];
}

export function nextLoad(previous: StoryLoad, result: ApiResult<StoryView>): StoryLoad {
  if (result.ok) {
    return { type: "loaded", view: result.value, refreshFailed: false };
  }

  const { failure } = result;
  if (failure.type === "rejected" && failure.code === "not_participant") {
    return { type: "not_joined" };
  }
  if (failure.type === "rejected" && failure.code === "not_found") {
    return { type: "not_found" };
  }
  // Checked before the reload rule below: a writer who left in another tab gets the way back in.
  if (failure.type === "left_story") {
    return {
      type: "left",
      participantId: failure.participantId,
      displayName: failure.displayName,
      opening: failure.opening,
      openingAuthorId: failure.openingAuthorId,
      openingIsMine: failure.openingIsMine,
    };
  }
  // A failed reload keeps the story on screen: the live socket retries on its own.
  if (previous.type === "loaded") {
    return { ...previous, refreshFailed: true };
  }

  return { type: "failed", failure };
}

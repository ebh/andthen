import type { StoryView } from "../../shared/api";
import { fetchStory, type ApiFailure, type ApiResult } from "../api/api";
import { whenAuthorsChange } from "../logic/changedAuthors";
import { createLatestRequest } from "../logic/latestRequest";
import { withPassageAdded } from "../logic/withPassageAdded";
import { onPassageAdded } from "./addedPassages";
import { drafts } from "./drafts";
import { STORY_WAIT_LIMIT_MS, resultWithin } from "./requestLimit";
import { currentSession, onSessionChange, onSessionEnd, sessionIsLoaded } from "./sessionToken";
import { createStore, type Store } from "./store";
import { storyAfterSignIn } from "./storyAfterSignIn";
import { startStoryLive, type StoryLive } from "./storyLive";

export type StoryLoad =
  | { type: "loading" }
  | { type: "loaded"; view: StoryView; refreshFailed: boolean }
  // The story exists but this browser hasn't joined it.
  | { type: "not_joined" }
  // The reader's session ended, or the server refuses it, so who they are in the story is not known.
  | SignedOut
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

/** `participantId` is who the reader was in the story, or null if this page never showed it. */
export interface SignedOut {
  type: "signed_out";
  participantId: string | null;
}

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
  // Set once a session has ended under this page, so an unknown reader is not taken for a new one.
  let ended: SignedOut | null = null;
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
      const load = story.getSnapshot();
      if (load.type !== "signed_out") {
        ended = load.type === "not_joined" ? null : signedOutOf(load);
        reopen();
      }
    });
    const stopSessionStart = onSessionChange(() => {
      if (currentSession() === null) {
        return;
      }

      ended = null;
      // A first load that has yet to be answered asks again by itself, in `refetch`.
      if (!["loading", "loaded"].includes(story.getSnapshot().type)) {
        reopen();
      }
    });

    // The words the reader sent stay on the page even when the load that follows fails.
    const stopAdded = onPassageAdded((added) => {
      const load = story.getSnapshot();
      if (load.type === "loaded" && added.storyId === storyId) {
        show({ ...load, view: withPassageAdded(load.view, added, Date.now()) });
      }
    });

    return () => {
      open = false;
      stopAdded();
      stopSessionEnd();
      stopSessionStart();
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
      // The request waits for this too, so what it goes out as is known.
      await sessionIsLoaded();
      const askedAs = currentSession();
      const result = await resultWithin(STORY_WAIT_LIMIT_MS, fetchStory(storyId));
      if (!isLatest()) {
        return;
      }

      const previous = story.getSnapshot();
      // Clerk was slow, so the answer is for nobody in particular and someone has signed in since.
      if (previous.type === "loading" && currentSession() !== askedAs) {
        refetch();
        return;
      }

      show(nextLoad(previous, result, ended));
    })();
  }

  function reopen(): void {
    show(LOADING);
    refetch();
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
    if (load.type === "loaded") {
      storyAfterSignIn.clear(storyId);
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

function signedOutOf(load: StoryLoad): SignedOut {
  if (load.type === "signed_out") {
    return load;
  }
  if (load.type === "loaded") {
    return { type: "signed_out", participantId: load.view.me };
  }

  return {
    type: "signed_out",
    participantId: load.type === "left" ? (load.participantId ?? null) : null,
  };
}

/** `ended` is set when the reader's session has ended while the page was open. */
export function nextLoad(
  previous: StoryLoad,
  result: ApiResult<StoryView>,
  ended: SignedOut | null = null,
): StoryLoad {
  if (result.ok) {
    return { type: "loaded", view: result.value, refreshFailed: false };
  }

  const { failure } = result;
  if (failure.type === "rejected" && failure.code === "not_participant") {
    return ended ?? { type: "not_joined" };
  }
  // The request went out again with a fresh token and was refused again, or the session has ended.
  if (failure.type === "rejected" && failure.code === "invalid_session_token") {
    return ended ?? signedOutOf(previous);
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

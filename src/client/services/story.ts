import type { StoryView } from "../../shared/api";
import { fetchStory, isRefusedSession, type ApiFailure, type ApiResult } from "../api/api";
import { whenAuthorsChange } from "../logic/changedAuthors";
import { createLatestRequest } from "../logic/latestRequest";
import { withoutStory, withStoryShown } from "../logic/storyInList";
import { withPassageAdded } from "../logic/withPassageAdded";
import { onPassageAdded } from "./addedPassages";
import { drafts } from "./drafts";
import { dropKeptValues } from "./keptValue";
import { createLoadRetry, mayPass } from "./loadRetry";
import { keptStories } from "./myStories";
import { keptName } from "./ownName";
import { STORY_WAIT_LIMIT_MS, resultWithin } from "./requestLimit";
import { currentSession, onSessionChange, onSessionEnd, sessionIsLoaded } from "./sessionToken";
import { createStore, type Store } from "./store";
import { storyAfterSignIn } from "./storyAfterSignIn";
import { onUserChanged } from "./userChanged";
import { startStoryLive, type StoryLive } from "./storyLive";

export type StoryLoad =
  | { type: "loading" }
  | { type: "loaded"; view: StoryView; refreshFailed: boolean }
  // The story exists but this browser hasn't joined it. An older Worker says nothing about it.
  | { type: "not_joined"; story: OpeningAndWriters | null }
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
      openingRemoved?: boolean | undefined;
      suspended?: boolean | undefined;
      needsCopyrightTerms: boolean;
      refreshFailed: boolean;
      retrying?: boolean;
    }
  // `unanswered` when the wait for the server ran out. It may still answer, and the story then opens.
  // `retrying` once the reader has asked for another try.
  | { type: "failed"; failure: ApiFailure; unanswered?: true; retrying?: true };

/** What the server tells someone about a story they have not joined. */
export interface OpeningAndWriters {
  opening: string;
  openingAuthorId: string;
  openingRemoved?: boolean | undefined;
  /** The writers who have not left, in turn order. */
  writerNames: readonly string[];
}

/** `participantId` is who the reader was in the story, or null if this page never showed it. */
export interface SignedOut {
  type: "signed_out";
  participantId: string | null;
}

const LOADING: StoryLoad = { type: "loading" };

export interface StoryStore extends Store<StoryLoad> {
  /** Loads the story again. Does nothing once the page has gone. */
  refetch: () => void;
  /** Asks again after a load that failed, and says that it is trying. */
  tryAgain: () => void;
}

/**
 * One story, loaded when its page mounts and kept up to date while the page shows it. The live
 * socket is open only while the story is loaded, because only a participant may listen.
 *
 * `authorsSeen` hears whose text a reply brings before the page can show it, so the list of
 * blocks is fetched again for an author it may not know. It hears nothing while the authors stay
 * the same: after a sign-in the list must wait for the merge, and a refetch would load it early.
 * A reply that a newer request has overtaken is dropped.
 *
 * A load that fails for a reason that may pass is tried again until one is answered. One that takes
 * too long counts as failed, but its answer is still used if it comes first.
 */
export function createStory(
  storyId: string,
  authorsSeen: (userIds: readonly string[]) => void,
): StoryStore {
  const latest = createLatestRequest();
  // The last load sent, until its wait runs out. It alone may say that the server can't be reached.
  let newest: object | null = null;
  // A retry overtakes nothing: a slow server may still answer the load before it.
  const retry = createLoadRetry(() => {
    ask(latest.join());
  });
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
      } else {
        // The page stays as it is. A load on its way would show that account's story, and keep its name.
        latest.cancel();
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
    const stopUserChange = onUserChanged(() => {
      ended = null;
      reopen();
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
      stopUserChange();
      latest.cancel();
      retry.cancel();
      stopLive();
    };
  });

  function refetch(): void {
    ask(latest.start());
  }

  // It asks again every few seconds, so it must not overtake or pile up on a server slower than that.
  function turnEnded(): void {
    if (newest === null) {
      ask(latest.join());
    }
  }

  function tryAgain(): void {
    const load = story.getSnapshot();
    if ((load.type === "failed" || load.type === "left") && load.retrying !== true) {
      show({ ...load, retrying: true });
      ask(latest.join());
    }
  }

  function ask(isLatest: () => boolean): void {
    // A send or a skip can finish after the writer has left the page.
    if (!open) {
      return;
    }

    retry.cancel();
    const thisLoad = {};
    newest = thisLoad;
    void (async () => {
      // The request waits for this too, so what it goes out as is known.
      await sessionIsLoaded();
      const askedAs = currentSession();
      const request = fetchStory(storyId);
      const limit = { passed: false };
      const result = await resultWithin(STORY_WAIT_LIMIT_MS, request, () => {
        limit.passed = true;
      });
      const isNewest = newest === thisLoad;
      if (isNewest) {
        newest = null;
      }
      if (isLatest() && (isNewest || isAnswer(result))) {
        take(result, askedAs, limit.passed);
      }
      if (limit.passed) {
        const late = await request;
        if (isLatest() && isAnswer(late)) {
          take(late, askedAs, false);
        }
      }
    })();
  }

  function take(result: ApiResult<StoryView>, askedAs: number | null, unanswered: boolean): void {
    const previous = story.getSnapshot();
    // The answer is for whoever was signed in then. A slow Clerk makes that nobody.
    const isRefusal = !result.ok && isAnswer(result);
    if (currentSession() !== askedAs && (previous.type === "loading" || isRefusal)) {
      refetch();
      return;
    }

    if (isAnswer(result)) {
      latest.cancel();
    }
    const next = nextLoad(previous, result, ended);
    show(next.type === "failed" && unanswered ? { ...next, unanswered } : next);
    if (result.ok) {
      retry.reset();
    } else {
      retry.after(result.failure);
    }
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
      drafts.takeForStory(storyId, load.view.me);
    }
    // A suspension is not the writer's doing, so it keeps what they had written.
    if (load.type === "left" && load.participantId !== undefined && load.suspended !== true) {
      drafts.clear(load.participantId);
    }
    if (load.type === "loaded") {
      storyAfterSignIn.clear(storyId);
    }
    keepName(load);
    keepForHome(load);
    story.update(() => load);

    if (load.type !== "loaded") {
      stopLive();
    } else if (live === null) {
      live = startStoryLive(storyId, load.view.turn.endsAt, { refetch, turnEnded });
    } else {
      live.setTurnEnd(load.view.turn.endsAt);
    }
  }

  function keepForHome(load: StoryLoad): void {
    if (load.type === "signed_out") {
      dropKeptValues();
      return;
    }

    const kept = keptStories.get();
    if (kept === null) {
      return;
    }

    if (load.type === "loaded") {
      keptStories.keep({ ...kept, stories: withStoryShown(kept.stories, storyId, load.view) });
    } else if (load.type === "left" || load.type === "not_joined" || load.type === "not_found") {
      keptStories.keep({ ...kept, stories: withoutStory(kept.stories, storyId) });
    }
  }

  return {
    subscribe: story.subscribe,
    getSnapshot: story.getSnapshot,
    refetch,
    tryAgain,
  };
}

/** Whether the server has said how the story stands, so that no other request need be waited for. */
function isAnswer(result: ApiResult<StoryView>): boolean {
  return result.ok || !mayPass(result.failure);
}

// A writer may have given their name to start or join this story.
function keepName(load: StoryLoad): void {
  if (load.type !== "loaded") {
    return;
  }

  const { me, participants } = load.view;
  const writer = participants.find(({ id }) => id === me);
  if (writer !== undefined) {
    keptName.keep({ type: "loaded", displayName: writer.displayName });
  }
}

/** The user IDs of everyone but the reader whose text the page shows for this load. */
export function otherAuthorsIn(load: StoryLoad): string[] {
  if (load.type === "loaded") {
    const { me, participants, passages } = load.view;
    const myUserId = participants.find(({ id }) => id === me)?.userId;

    return passages.map(({ authorId }) => authorId).filter((authorId) => authorId !== myUserId);
  }

  if (load.type === "not_joined") {
    return load.story === null ? [] : [load.story.openingAuthorId];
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
    return ended ?? { type: "not_joined", story: null };
  }
  if (failure.type === "not_participant") {
    const { opening, openingAuthorId, openingRemoved, writerNames } = failure;
    const story = { opening, openingAuthorId, openingRemoved, writerNames };

    return ended ?? { type: "not_joined", story };
  }
  if (isRefusedSession(failure)) {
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
      openingRemoved: failure.openingRemoved,
      suspended: failure.suspended,
      needsCopyrightTerms: failure.needsCopyrightTerms,
      refreshFailed: false,
    };
  }
  // A failed reload keeps the story on screen, and the way back to one the reader left.
  if (previous.type === "loaded") {
    return { ...previous, refreshFailed: true };
  }
  if (previous.type === "left") {
    return { ...previous, refreshFailed: true, retrying: false };
  }

  return { type: "failed", failure };
}

import type { CreateStoryRequest } from "../../shared/api";
import { createStory, type ApiFailure, type ApiResult } from "../api/api";
import { openingDraft, type OpeningDraft } from "./openingDraft";
import { STORY_WAIT_LIMIT_MS, resultWithin } from "./requestLimit";
import { isSuspensionRefusal, refusedTextField } from "../logic/messages";
import type { EarlierStart } from "../logic/newStory";
import { createStore, type Store } from "./store";

export interface StoryStartState {
  sending: boolean;
  /** Why the last try failed, until the next one or a change to what was written. */
  failure: ApiFailure | null;
  /** The opening the content filter refused, when `failure` is that refusal. */
  refusedOpening?: string;
  /** A story with no answer yet is remembered while a page is open; one that started, until the next change. */
  earlier: EarlierStart;
}

export interface StoryStart extends Store<StoryStartState> {
  /**
   * Sends a new story, and resolves to its ID, or to the failure. It goes on if the writer leaves the
   * page, and a page that opens meanwhile shows it. Resolves to null while another is on its way.
   * Resolves to null too when no answer comes in time: the story may still have started, and is
   * listed if one comes later. `tellsItself` says whether the page has shown a failure in a place of its own.
   */
  send: (
    request: CreateStoryRequest,
    account: string | null,
    tellsItself?: (failure: ApiFailure) => boolean,
  ) => Promise<ApiResult<string> | null>;
  /**
   * For when the writer changes `changed`. A story that may have started is still remembered, a
   * suspension still stands, and a text the content filter refused stays refused until it changes.
   */
  forgetOutcome: (changed: "opening" | "displayName") => void;
}

const IDLE: StoryStartState = { sending: false, failure: null, earlier: null };

const startedListeners = new Set<() => void>();

/** Calls `listener` after each story started here, for what lists the user's stories. */
export function onStoryStarted(listener: () => void): () => void {
  startedListeners.add(listener);

  return () => {
    startedListeners.delete(listener);
  };
}

/** How many stories were started here since the app opened. */
export const storiesStarted = createStore(0);

export function createStoryStart(
  create: typeof createStory,
  draft: Pick<OpeningDraft, "clearIfStill">,
): StoryStart {
  // A failure lasts while a page shows it. One that comes with no page open waits for the next.
  const store = createStore<StoryStartState>(IDLE, () => () => {
    store.update(({ sending }) => ({ ...IDLE, sending }));
  });
  /** The openings of stories that started late, since the last send. */
  const startedLate = new Set<string>();

  function forgetOutcome(changed: "opening" | "displayName"): void {
    const { failure, earlier } = store.getSnapshot();
    const refused = refusedTextField(failure);
    const stands = isSuspensionRefusal(failure) || (refused !== undefined && refused !== changed);
    const kept = stands ? failure : null;
    if (failure !== kept || earlier === "started") {
      store.update((state) => ({ ...state, failure: kept, earlier: unansweredIn(state) }));
    }
  }

  function noteStarted(account: string | null, opening: string): void {
    draft.clearIfStill(account, opening);
    storiesStarted.update((count) => count + 1);
    for (const listener of startedListeners) {
      listener();
    }
  }

  async function noteLateStart(
    sent: ReturnType<typeof createStory>,
    account: string | null,
    opening: string,
  ): Promise<void> {
    if ((await sent).ok) {
      startedLate.add(opening);
      store.update(({ sending }) => ({ ...IDLE, sending, earlier: "started" }));
      noteStarted(account, opening);
    }
  }

  return {
    subscribe: store.subscribe,
    getSnapshot: store.getSnapshot,
    async send(request, account, tellsItself = () => false) {
      if (store.getSnapshot().sending) {
        return null;
      }

      startedLate.clear();
      store.update((state) => ({ sending: true, failure: null, earlier: unansweredIn(state) }));
      const answer = { isLate: false };
      const sent = create(request);
      const result = await resultWithin(STORY_WAIT_LIMIT_MS, sent, () => {
        answer.isLate = true;
      });
      if (answer.isLate) {
        store.update(({ earlier }) => ({ ...IDLE, earlier: earlier ?? "unanswered" }));
        void noteLateStart(sent, account, request.opening);

        return null;
      }
      if (!result.ok) {
        // An earlier try of the same story has started it, so this refusal no longer matters.
        const isMoot = startedLate.has(request.opening);
        const failure = tellsItself(result.failure) || isMoot ? null : result.failure;
        const refused = refusedTextField(failure) === "opening";
        store.update(({ earlier }) => ({
          ...IDLE,
          failure,
          earlier,
          ...(refused && { refusedOpening: request.opening }),
        }));

        return result;
      }

      store.update(() => IDLE);
      noteStarted(account, request.opening);

      return { ok: true, value: result.value.storyId };
    },
    forgetOutcome,
  };
}

function unansweredIn({ earlier }: StoryStartState): EarlierStart {
  return earlier === "unanswered" ? earlier : null;
}

export const storyStart = createStoryStart(createStory, openingDraft);

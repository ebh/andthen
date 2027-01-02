import type { PreviewHandoverResponse } from "../../shared/api";
import type { HandoverType } from "../../shared/handover";
import { previewHandover, redeemHandover, undoHandover, type ApiFailure } from "../api/api";
import { appSecret } from "../platform/platformAppSecret";
import type { AppSecret } from "./appSecret";
import { drafts } from "./drafts";
import { createStore, type Store } from "./store";
import { browserTurnAlerts, startTurnAlerts } from "./turnAlerts";
import { tellUserChanged } from "./userChanged";

/** The pass a link brought to the app, and how the browser came to make it. */
export interface ArrivedPass {
  /** Only a pass the app asked for proves that the browser is this person's own. */
  type: Exclude<HandoverType, "typed">;
  secret: string;
}

export type ArrivedPassState =
  | { type: "loading" }
  /** Waits for the person. `failure` is why the last yes did not work. */
  | { type: "asking"; person: PreviewHandoverResponse; busy: boolean; failure: ApiFailure | null }
  | { type: "failed"; failure: ApiFailure }
  /** The app is them now, and `onDone` has said so. */
  | { type: "done" };

export interface ArrivedPassStore extends Store<ArrivedPassState> {
  /** The person's yes, also to putting stories together where the page asks for that. */
  agree: () => void;
  /** Asks the server again after `failed`. */
  tryAgain: () => void;
}

export interface HandoverEnvironment {
  preview: typeof previewHandover;
  redeem: typeof redeemHandover;
  secret: Pick<AppSecret, "read" | "forget"> | null;
  keepUnsentPassage: (storyId: string, text: string) => void;
  tellUserChanged: () => void;
  /** Saves the app's push address again, for whoever it is now. */
  refreshTurnAlerts: () => Promise<void>;
}

interface PageCalls {
  /** Hears whose text the page is about to show, so that blocks are known for them. */
  authorsSeen: (userIds: readonly string[]) => void;
  /** Called once the app is the other person, with the story their browser had open. */
  onDone: (storyId: string | null) => void;
}

/**
 * Asks who a pass would make this app, and uses it. A pass the app asked for is used at once, unless
 * that puts stories together. Any other could have come from a stranger, so the person is asked.
 * Starts when its page mounts. An answer after the page has gone still counts, but opens nothing.
 */
export function createArrivedPass(
  { type, secret }: ArrivedPass,
  { authorsSeen, onDone }: PageCalls,
  environment: HandoverEnvironment = appEnvironment,
): ArrivedPassStore {
  let isShown = false;
  const state = createStore<ArrivedPassState>({ type: "loading" }, () => {
    isShown = true;
    void load();

    return () => {
      isShown = false;
    };
  });

  async function request(): Promise<{ secret: string; appSecret?: string }> {
    const kept = type === "app_started" ? ((await environment.secret?.read()) ?? null) : null;

    return { secret, ...(kept !== null && { appSecret: kept }) };
  }

  async function load(): Promise<void> {
    const answer = await environment.preview(await request());
    if (!answer.ok) {
      state.update(() => ({ type: "failed", failure: answer.failure }));
      return;
    }

    const person = answer.value;
    if (type === "app_started" && !person.needsMerge) {
      await use(false, (failure) => ({ type: "failed", failure }));
      return;
    }
    if (person.openingAuthorId !== null) {
      authorsSeen([person.openingAuthorId]);
    }
    state.update(() => ({ type: "asking", person, busy: false, failure: null }));
  }

  async function use(
    mergeStories: boolean,
    failed: (failure: ApiFailure) => ArrivedPassState,
  ): Promise<void> {
    const answer = await environment.redeem({ ...(await request()), mergeStories });
    if (!answer.ok) {
      state.update(() => failed(answer.failure));
      return;
    }

    const { storyId, unsentPassage } = answer.value;
    if (storyId !== null && unsentPassage !== undefined) {
      environment.keepUnsentPassage(storyId, unsentPassage);
    }
    // Left behind, the secret is only one that no pass answers to any more.
    await environment.secret?.forget().catch(() => undefined);
    environment.tellUserChanged();
    void environment.refreshTurnAlerts();
    state.update(() => ({ type: "done" }));
    if (isShown) {
      onDone(storyId);
    }
  }

  return {
    subscribe: state.subscribe,
    getSnapshot: state.getSnapshot,
    agree() {
      const asked = state.getSnapshot();
      if (asked.type !== "asking" || asked.busy) {
        return;
      }

      const { person } = asked;
      state.update(() => ({ type: "asking", person, busy: true, failure: null }));
      void use(person.needsMerge, (failure) =>
        canAskAgain(failure)
          ? { type: "asking", person, busy: false, failure }
          : { type: "failed", failure },
      );
    },
    tryAgain() {
      if (state.getSnapshot().type === "failed") {
        state.update(() => ({ type: "loading" }));
        void load();
      }
    },
  };
}

// The question no longer fits once the app has gained stories of its own, and a pass that stopped
// working stays so.
function canAskAgain(failure: ApiFailure): boolean {
  return !(
    failure.type === "rejected" &&
    ["handover_needs_merge", "handover_invalid", "user_suspended"].includes(failure.code)
  );
}

/**
 * Makes this app nobody again, for someone who says that it opened as the wrong person. Its push
 * address goes first, while the app is still them: nothing on the server ties one to a device. False
 * when either could not be done, and then the app stays as it was.
 */
export async function stopBeingThem(
  environment = {
    turnOffAlerts: () => browserTurnAlerts().turnOff(),
    undo: undoHandover,
    tellUserChanged,
  },
): Promise<boolean> {
  if (!(await environment.turnOffAlerts()) || !(await environment.undo()).ok) {
    return false;
  }
  environment.tellUserChanged();

  return true;
}

const appEnvironment: HandoverEnvironment = {
  preview: previewHandover,
  redeem: redeemHandover,
  secret: appSecret,
  keepUnsentPassage: drafts.keepForStory,
  tellUserChanged,
  refreshTurnAlerts: startTurnAlerts,
};

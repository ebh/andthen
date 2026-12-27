import {
  fetchMe,
  giveSuggestionConsent,
  isRefusedSession,
  withdrawSuggestionConsent,
  type ApiFailure,
  type ApiResult,
} from "../api/api";
import { createLatestRequest } from "../logic/latestRequest";
import {
  AGREED,
  afterAnswer,
  afterAskFailed,
  afterLeaving,
  hasAnswer,
  type SuggestionsSetting,
} from "../logic/suggestionsSetting";
import { onDeviceUserAdded } from "./account";
import { onDataDeleted } from "./dataDeleted";
import { dropKeptValues, onKeptValuesDropped } from "./keptValue";
import { STORY_WAIT_LIMIT_MS, resultWithin } from "./requestLimit";
import { currentSession, onSessionChange } from "./sessionToken";
import { createStore, type Store } from "./store";
import type { MeResponse } from "../../shared/api";

const LOADING: SuggestionsSetting = { type: "loading" };
const NOT_AGREED: SuggestionsSetting = { type: "notAgreed" };
const LOAD_FAILED: SuggestionsSetting = { type: "loadFailed", retrying: false };
const STOP_FAILED: SuggestionsSetting = { type: "agreed", stopping: false, stopFailed: true };

/** Null when there was nothing to do, or when something newer has overtaken it. */
type Outcome = SuggestionsSetting | null;

export interface SuggestionsSettingStore extends Store<SuggestionsSetting> {
  /** The setting for one page, which asks again each time `onReturn` says its reader is back. */
  visit: (onReturn: (listener: () => void) => () => void) => Store<SuggestionsSetting>;
  /** Asks again after a load that failed. Resolves to what came of it. */
  retry: () => Promise<Outcome>;
  /** Withdraws the consent. Resolves to what came of it, though the page may have gone by then. */
  stop: () => Promise<Outcome>;
}

const latest = createLatestRequest();
let withdrawal: object | null = null;
let lastWithdrawal: object | null = null;
let asksAfterWithdrawal = false;
/** Whether a yes that answered late may have undone the withdrawal on show. Only the server knows. */
let mayBeUndone = false;
let isOpen = false;
/** Whether what is on show was said of someone who has signed out while the page has been open. */
let isOfSignedOutUser = false;

const setting = createStore<SuggestionsSetting>(LOADING, () => {
  isOpen = true;
  ask();

  return () => {
    isOpen = false;
    latest.cancel();
    show(afterLeaving);
  };
});

// Heard with no page open too, because the answer outlives the page and was one user's.
onSessionChange(() => {
  if (isOpen && currentSession() === null && hasAnswer(setting.getSnapshot())) {
    keepUntilAnswered();
  } else {
    forget();
  }
});
onDataDeleted(forget);
onDeviceUserAdded(() => {
  // The account has its own answer. An open page keeps the old one on show until that comes.
  if (isOpen) {
    ask();
  } else {
    forget();
  }
});
onKeptValuesDropped(() => {
  // A load that a refused session has just failed would only be refused again.
  if (setting.getSnapshot().type !== "loadFailed") {
    forget();
  }
});

/**
 * Whether the user has given suggestion consent, asked for while a page shows it. One for the whole
 * app: the last answer is there at once on the next visit, and a withdrawal outlives its page.
 */
export const suggestionsSetting: SuggestionsSettingStore = {
  subscribe: setting.subscribe,
  getSnapshot: setting.getSnapshot,
  visit: (onReturn) => ({
    subscribe: (listener) => {
      const stops = [onReturn(ask), setting.subscribe(listener)];

      return () => {
        for (const stop of stops) {
          stop();
        }
      };
    },
    getSnapshot: setting.getSnapshot,
  }),
  retry: async () => {
    const shown = setting.getSnapshot();
    if (shown.type !== "loadFailed" || shown.retrying) {
      return null;
    }

    show(() => ({ type: "loadFailed", retrying: true }));

    return load();
  },
  stop: withdraw,
};

/** Records the user's yes, so that the setting knows of it at once. */
export async function agreeToSuggestions(): Promise<ApiResult<null>> {
  const session = currentSession();
  const withdrawalBefore = lastWithdrawal;
  const result = await giveSuggestionConsent();
  if (!result.ok || session !== currentSession()) {
    return result;
  }

  if (withdrawalBefore === lastWithdrawal) {
    // Later than any withdrawal still on its way, whose answer is then of no use.
    withdrawal = null;
    mayBeUndone = false;
    latest.cancel();
    show(() => AGREED);
  } else {
    mayBeUndone = true;
    ask();
  }

  return result;
}

/**
 * The server has refused to suggest anything without consent, so a yes known here has gone.
 * `askedIn` is the session that asked, because the refusal is of no other user.
 */
export function suggestionsWereRefused(askedIn: number | null): void {
  if (askedIn !== currentSession()) {
    return;
  }

  latest.cancel();
  showAnswer(false);
}

/**
 * Asks the server about the user for a page that needs more of the answer than the setting. The
 * setting learns from it too, so that its own page opens with an answer and not with "Loading…".
 */
export async function fetchMeForSetting(): Promise<ApiResult<MeResponse>> {
  // While a withdrawal is on its way the answer could still be yes.
  const isCurrent = withdrawal === null ? latest.join() : () => false;
  const result = await fetchMe();
  if (result.ok && result.value.suggestionConsent !== undefined && isCurrent()) {
    showAnswer(result.value.suggestionConsent);
  }

  return result;
}

function forget(): void {
  withdrawal = null;
  asksAfterWithdrawal = false;
  latest.cancel();
  show(() => LOADING);
  if (isOpen) {
    ask();
  }
}

/**
 * The page still has whoever signed out in front of it, so their answer stays on show until the next
 * one comes, and nothing moves if that is the same. It is gone if none comes, and can't be acted on.
 */
function keepUntilAnswered(): void {
  withdrawal = null;
  asksAfterWithdrawal = false;
  show((shown) => (shown.type === "agreed" ? AGREED : NOT_AGREED));
  isOfSignedOutUser = true;
  ask();
}

/** Nothing that was said of another user is built on. */
function show(change: (shown: SuggestionsSetting) => SuggestionsSetting): void {
  const isOfAnother = isOfSignedOutUser;
  isOfSignedOutUser = false;
  setting.update((shown) => change(isOfAnother ? LOADING : shown));
}

function ask(): void {
  void load();
}

/** Resolves to what is shown for the answer, and to null for one that something newer overtook. */
async function load(): Promise<Outcome> {
  // An answer read while a withdrawal is on its way could still be yes.
  if (withdrawal !== null) {
    asksAfterWithdrawal = true;
    return null;
  }

  const isLatest = latest.start();
  const result = await resultWithin(STORY_WAIT_LIMIT_MS, fetchMe());
  if (!isLatest()) {
    return null;
  }

  if (result.ok) {
    showAnswer(result.value.suggestionConsent);
  } else if (isRefusedSession(result.failure)) {
    endRefusedSession();
  } else {
    showAskFailed();
  }

  return takeOutcome();
}

/** `consent` is undefined from an older Worker, which does not say. */
function showAnswer(consent: boolean | undefined): void {
  if (consent === undefined) {
    showAskFailed();
  } else {
    mayBeUndone = false;
    show((shown) => afterAnswer(shown, consent));
  }
}

function showAskFailed(): void {
  show((shown) => (mayBeUndone ? LOAD_FAILED : afterAskFailed(shown)));
}

/** What is on show was the ended session's. */
function endRefusedSession(): void {
  show(() => LOAD_FAILED);
  dropKeptValues();
}

async function withdraw(): Promise<Outcome> {
  const shown = setting.getSnapshot();
  if (shown.type !== "agreed" || shown.stopping || isOfSignedOutUser) {
    return null;
  }

  const mine = {};
  withdrawal = mine;
  lastWithdrawal = mine;
  mayBeUndone = false;
  latest.cancel();
  show(() => ({ type: "agreed", stopping: true, stopFailed: false }));
  const result = await resultWithin(STORY_WAIT_LIMIT_MS, withdrawSuggestionConsent());
  const stopped = result.ok || (namesNobody(result.failure) && (await holdsNoConsent()));
  if (withdrawal !== mine) {
    return null;
  }

  withdrawal = null;
  if (!result.ok && isRefusedSession(result.failure)) {
    endRefusedSession();
  } else {
    show(() => (stopped ? { type: "stopped" } : STOP_FAILED));
  }
  const outcome = takeOutcome();
  if (asksAfterWithdrawal) {
    asksAfterWithdrawal = false;
    ask();
  }

  return outcome;
}

/** With no page open it is over at once, except a failure to stop, which is kept for the next visit. */
function takeOutcome(): SuggestionsSetting {
  const outcome = setting.getSnapshot();
  if (!isOpen && outcome.type !== "agreed") {
    show(afterLeaving);
  }

  return outcome;
}

/** Nothing may be held of whoever asked. A Worker from before there was a way to withdraw says the same. */
function namesNobody(failure: ApiFailure): boolean {
  return failure.type === "rejected" && failure.code === "not_found";
}

async function holdsNoConsent(): Promise<boolean> {
  const result = await resultWithin(STORY_WAIT_LIMIT_MS, fetchMe());

  return result.ok && result.value.suggestionConsent === false;
}

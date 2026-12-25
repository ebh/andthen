import type { ApiFailure, ApiResult } from "../api/api";
import { describeFailure } from "./messages";

/**
 * A failed send says whether to reload the story and what to tell the writer. The caller keeps
 * the draft on a failure: after a 409 or 403 the turn may come back, and the text took effort.
 */
export type SendOutcome =
  | { type: "sent" }
  // `refusesText` is for the content filter, whose refusal is about what was written.
  | { type: "failed"; refetch: boolean; notice: string; refusesText?: true };

/** The board always reloads the story after a skip, so a skip carries only a notice. */
export interface SkipOutcome {
  notice: string | null;
}

/**
 * A failed leave says whether to reload the story. The dialog says who gets the turn; the story
 * it was worked out from may have moved on.
 */
export type LeaveOutcome = { type: "left" } | { type: "failed"; refetch: boolean; error: string };

export interface DraftState {
  draft: string;
  replacedDraft: string | null;
}

/** `timedOut` says the server has yet to answer, so it may still add the passage. */
export function sendOutcome(result: ApiResult<unknown>, timedOut = false): SendOutcome {
  if (result.ok) {
    return { type: "sent" };
  }
  if (timedOut) {
    return { type: "failed", refetch: true, notice: NO_ANSWER };
  }

  return {
    type: "failed",
    refetch: isStoryOutOfDate(result.failure),
    notice:
      result.failure.type === "network"
        ? "Couldn’t add your passage. Check your connection and try again."
        : describeFailure(result.failure, CONTRIBUTE_MESSAGES),
    ...(result.failure.type === "rejected" &&
      result.failure.code === "text_not_allowed" && { refusesText: true }),
  };
}

export function skipOutcome(result: ApiResult<unknown>): SkipOutcome {
  if (result.ok) {
    return { notice: null };
  }

  return { notice: describeFailure(result.failure, SKIP_MESSAGES) };
}

export function leaveOutcome(result: ApiResult<unknown>): LeaveOutcome {
  if (result.ok) {
    return { type: "left" };
  }

  return {
    type: "failed",
    refetch: isStoryOutOfDate(result.failure),
    error: describeFailure(result.failure, LEAVE_MESSAGES),
  };
}

export function editDraft(state: DraftState, text: string): DraftState {
  return { ...state, draft: text };
}

export function applySuggestion({ draft, replacedDraft }: DraftState, text: string): DraftState {
  const replaced = draft.trim() === "" || draft === text ? null : draft;

  return { draft: text, replacedDraft: replacedDraft ?? replaced };
}

export function undoSuggestion(state: DraftState): DraftState {
  return { draft: state.replacedDraft ?? state.draft, replacedDraft: null };
}

const CLOCK_SLACK_MS = 15_000;

export function turnLostLine(endedAt: number | null, now: number): string {
  const ranOut = endedAt !== null && endedAt - now < CLOCK_SLACK_MS;

  return `${ranOut ? "Your time ran out." : "Your turn passed."} Your text is kept for your next turn.`;
}

// Each of these means the page's picture of the story is out of date. `not_participant` sends
// the refetch to a 403, which swaps the page for the join page, and `invalid_session_token` to a 401,
// which asks the reader to sign in.
const REFETCH_CODES = new Set([
  "stale_turn",
  "not_your_turn",
  "not_participant",
  "invalid_session_token",
  // The suspension takes them out of the story, and the refetch shows that.
  "user_suspended",
]);

// `left_story` is the same, with the refetch swapping the page for the rejoin screen.
export function isStoryOutOfDate(failure: ApiFailure): boolean {
  return (
    failure.type === "left_story" ||
    (failure.type === "rejected" && REFETCH_CODES.has(failure.code))
  );
}

/** For an answer that comes after the story it was about has left the screen. */
export const ANSWERED_LATE = {
  skip: "You opened another page first, so you didn’t skip that turn.",
  leave: "You opened another page first, so you didn’t leave that story.",
};

// `docs/turn-persistence.md` says why it can’t be added twice.
const NO_ANSWER =
  "The server hasn’t answered yet. Your text is kept. You can send it again, and it won’t be added twice.";

const CONTRIBUTE_MESSAGES = {
  stale_turn:
    "The story changed while you were writing. Your text is kept. Check whose turn it is, then send again.",
  not_your_turn: "It’s no longer your turn. Your text is kept in case the turn comes back to you.",
  not_participant: "You’re not part of this story. Join it to write.",
  invalid_passage: "That passage can’t be sent. Check that it isn’t empty or too long.",
  text_not_allowed:
    "Couldn’t add your passage. Part of it breaks the rules. Change it and try again.",
};

const LEAVE_MESSAGES = {
  stale_turn: "The story changed just now. Check who has the turn, then try again.",
  not_participant: "You’re not part of this story.",
};

const SKIP_MESSAGES = {
  stale_turn: "The turn had already moved on, so nothing was skipped.",
  no_one_to_skip_to: "There’s no one else to take the turn.",
  not_participant: "You’re not part of this story. Join it to write.",
  cannot_skip_self: "You can’t skip your own turn.",
};

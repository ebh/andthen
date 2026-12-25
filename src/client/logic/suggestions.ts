import type { SuggestionsResponse } from "../../shared/api";
import type { ApiFailure, ApiResult } from "../api/api";
import { describeFailure } from "./messages";
import { isStoryOutOfDate } from "./storyBoard";

export type SuggestionsState =
  | { type: "idle" }
  | { type: "loading" }
  /** The server wants the user's yes first. `saving` while it is being recorded. */
  | { type: "consent"; saving: boolean; error: string | null }
  | { type: "shown"; suggestions: readonly string[] }
  | { type: "failed"; message: string };

/** Heads the statement that asks for the yes, and is what a screen reader hears when it appears. */
export const SUGGESTION_CONSENT_TITLE = "Send story text to AI?";

/** Why a yes was not recorded, said so that nobody takes it as given. */
export function consentNotSaved(failure: ApiFailure): string {
  return describeFailure(failure, {}, "Couldn’t save your choice. Try again.");
}

/** What a screen reader hears when suggestions arrive. */
export function suggestionsAnnouncement(count: number): string {
  return count === 1 ? "1 suggestion" : `${count.toString()} suggestions`;
}

/** What to show for a finished request, and whether the page's picture of the story is out of date. */
export function suggestionsOutcome(result: ApiResult<SuggestionsResponse>): {
  state: SuggestionsState;
  refetch: boolean;
} {
  if (result.ok) {
    return { state: { type: "shown", suggestions: result.value.suggestions }, refetch: false };
  }

  const { failure } = result;
  if (failure.type === "rejected" && failure.code === "suggestion_consent_missing") {
    return { state: { type: "consent", saving: false, error: null }, refetch: false };
  }

  return {
    state: { type: "failed", message: describeFailure(failure, FAILURE_MESSAGES) },
    refetch: isStoryOutOfDate(failure),
  };
}

const FAILURE_MESSAGES = {
  ai_rate_limited:
    "You’ve used your suggestions for this hour. Try again later, or write your own passage.",
  ai_unavailable: "Suggestions aren’t available right now. You can still write your own passage.",
  not_your_turn: "It’s no longer your turn.",
};

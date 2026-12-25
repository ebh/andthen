import type { SuggestionsResponse } from "../../shared/api";
import type { ApiResult } from "../api/api";
import { describeFailure } from "./messages";
import { isStoryOutOfDate } from "./storyBoard";

export type SuggestionsState =
  | { type: "idle" }
  | { type: "loading" }
  | { type: "shown"; suggestions: readonly string[] }
  | { type: "failed"; message: string };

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

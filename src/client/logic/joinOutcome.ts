import type { ApiFailure, ApiResult } from "../api/api";
import { isSuspensionRefusal } from "./messages";

export type JoinOutcome =
  | { type: "joined" }
  // The story's page says so, and offers a sign-in, once it has loaded again.
  | { type: "session_refused" }
  | { type: "failed"; failure: ApiFailure; canRetry: boolean };

/**
 * ok and `already_joined` (another tab got there first) both mean joined. A full story stays full
 * and a suspension stands, so neither can be retried: retrying would only fail again.
 */
export function joinOutcome(result: ApiResult<unknown>): JoinOutcome {
  if (result.ok) {
    return { type: "joined" };
  }

  const { failure } = result;
  if (failure.type === "rejected" && failure.code === "already_joined") {
    return { type: "joined" };
  }
  if (failure.type === "rejected" && failure.code === "invalid_session_token") {
    return { type: "session_refused" };
  }

  const isFull = failure.type === "rejected" && failure.code === "story_full";

  return { type: "failed", failure, canRetry: !isFull && !isSuspensionRefusal(failure) };
}

import type { ApiFailure } from "../api/api";
import { describeFailure } from "./messages";
import { isStoryOutOfDate } from "./storyBoard";

export const REPORT_SENT = "Report sent.";
export const REPORT_PASSAGE_GONE = "This passage was removed, so there’s nothing to report.";
/** The longest failure a send usually has, so the panel keeps its height for it. */
export const REPORT_NOT_SENT = "Couldn’t send your report. Check your connection and try again.";
export const REPORT_LIMIT_REACHED =
  "You’ve sent all the reports of suggestions you can this hour. Try again later.";

/** What to tell someone whose report did not go, and whether the story has moved on. */
export function reportFailure(failure: ApiFailure): { message: string; refetch: boolean } {
  // Removed since the page loaded, or no longer in a story this person reads.
  const gone = failure.type === "rejected" && failure.code === "not_found";

  return { message: describeNotSent(failure), refetch: gone || isStoryOutOfDate(failure) };
}

function describeNotSent(failure: ApiFailure): string {
  if (failure.type === "network") {
    return REPORT_NOT_SENT;
  }
  if (failure.type === "client_outdated") {
    return describeFailure(failure);
  }
  if (failure.type === "rejected" && failure.code === "invalid_session_token") {
    return describeFailure(failure);
  }
  if (failure.type === "rejected" && failure.code === "too_many_reports") {
    return REPORT_LIMIT_REACHED;
  }

  const gone = failure.type === "rejected" && failure.code === "not_found";

  return gone ? REPORT_PASSAGE_GONE : "Couldn’t send your report. Try again.";
}

import type { ApiFailure } from "../api/api";
import type { BlockAction } from "./blocks";

/** Two lines that share one row. At most one is non-empty, and both are empty when all is well. */
export interface BlocksNotice {
  /** Progress, such as "Blocking…". */
  progress: string;
  /** A failure of the last change. */
  failure: string;
}

/**
 * The line for the whole page. The page always renders both lines, empty when there is nothing to
 * say, so a screen reader announces the text that arrives and the story text never moves.
 */
export function blocksNotice(blocks: {
  working: string | null;
  error: string | null;
}): BlocksNotice {
  return blocks.working === null
    ? { progress: "", failure: blocks.error ?? "" }
    : { progress: blocks.working, failure: "" };
}

/** The line shown while a Block or Unblock request is out. */
export function describeBlockProgress(action: BlockAction): string {
  return action === "block" ? "Blocking…" : "Unblocking…";
}

/**
 * The line shown when a Block or Unblock failed. It names the action but never the user: a display
 * name can be 40 characters, and the line must fit one row on a 375px phone so the story text
 * below never moves when it appears. That is why these skip the shared wording.
 */
export function describeBlockFailure(action: BlockAction, failure: ApiFailure): string {
  return `Couldn’t ${action}. ${reason(failure)}`;
}

function reason(failure: ApiFailure): string {
  if (failure.type === "network") {
    return "Check your connection.";
  }
  if (failure.type === "client_outdated") {
    return "Reload the page.";
  }
  if (failure.type === "rejected") {
    switch (failure.code) {
      case "cannot_block_self":
        return "That’s you.";
      case "not_found":
        return "Reload the page.";
    }
  }

  return "Try again.";
}

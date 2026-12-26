import type { ApiFailure } from "../api/api";
import type { BlockAction, HiddenReason } from "./blocks";

const FITS_ONE_LINE = 36;

/** What stands in for hidden text. No words here ever hold that text. */
export const OPENING_HIDDEN_TEXT = "Hidden opening";

/** What stands in for a removed passage, on screen and to a screen reader. */
export const REMOVED_PASSAGE_TEXT = "This passage was removed.";

export function hiddenPassageText(authorName: string, hiddenReason: HiddenReason): string {
  return hiddenReason === "blocked" ? `Hidden: you blocked ${authorName}` : "Hidden passage";
}

/** Kept on one line when it fits, because a tint that breaks looks like two hidden passages. */
export function onOneLine(text: string, textScale: number): string {
  return text.length * textScale <= FITS_ONE_LINE ? text.replaceAll(" ", "\u00A0") : text;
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

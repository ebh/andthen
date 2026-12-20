import type { StoryView } from "../../shared/api";
import { TURN_WINDOW_MS } from "../../shared/validation";

/** How many writers the row shows before it folds the rest into a count. */
export const WRITERS_SHOWN = 5;

export interface RowWriter {
  id: string;
  displayName: string;
  initials: string;
  hasTurn: boolean;
}

export interface WritersRowContent {
  /** Starts with the turn holder, so the next writer sits beside them. */
  writers: RowWriter[];
  /** Writers beyond `WRITERS_SHOWN`, shown only as a count. */
  hiddenCount: number;
}

/** The first letter of the first and last word of a name, in capitals; "?" for a blank name. */
export function initialsOf(displayName: string): string {
  const words = displayName.split(/\s+/).filter((word) => word !== "");
  const first = words[0];
  const last = words.at(-1);
  if (first === undefined || last === undefined) {
    return "?";
  }

  const letters = words.length > 1 ? [first, last] : [first];

  return letters.map((word) => Array.from(word)[0]?.toUpperCase() ?? "").join("");
}

/**
 * The writers in turn order from the one holding the turn, so the row reads as "now, next, then
 * the rest". While the story waits for someone to join nobody holds the turn and the order is
 * the stored one.
 */
export function writersRowContent(view: StoryView): WritersRowContent {
  const holderIndex = Math.max(
    view.participants.findIndex(({ id }) => id === view.turn.holderId),
    0,
  );
  const fromHolder = [
    ...view.participants.slice(holderIndex),
    ...view.participants.slice(0, holderIndex),
  ];

  return {
    writers: fromHolder.slice(0, WRITERS_SHOWN).map(({ id, displayName }) => ({
      id,
      displayName,
      initials: initialsOf(displayName),
      hasTurn: id === view.turn.holderId,
    })),
    hiddenCount: Math.max(fromHolder.length - WRITERS_SHOWN, 0),
  };
}

/** How much of the turn window is left, as a whole percentage from 0 to 100. */
export function timeLeftPercent(endsAt: number, now: number): number {
  const fraction = (endsAt - now) / TURN_WINDOW_MS;

  return Math.round(Math.min(Math.max(fraction, 0), 1) * 100);
}

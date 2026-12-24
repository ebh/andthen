import type { StoryView } from "../../shared/api";
import { afterContribution } from "../../shared/turnOrder";
import { TURN_WINDOW_MS } from "../../shared/validation";
import { turnOrderState } from "./storyRules";

/** A passage the server has just accepted from the reader. */
export interface AddedPassage {
  storyId: string;
  /** The reader's participant ID, and the turn they wrote in. */
  participantId: string;
  turnVersion: number;
  passageId: string;
  text: string;
  startsParagraph: boolean;
}

/**
 * The story with the reader's new passage at its end and the turn passed on, as the server will
 * show it. A story that has moved on from the turn it was written in holds it already.
 */
export function withPassageAdded(view: StoryView, added: AddedPassage, now: number): StoryView {
  const position = view.participants.findIndex(({ id }) => id === added.participantId);
  const author = view.participants[position];
  if (author === undefined || view.me !== author.id || view.turn.holderId !== author.id) {
    return view;
  }

  const next = afterContribution(turnOrderState(view, position), 0, {
    contributorPosition: position,
    turnVersion: added.turnVersion,
  });
  if (!next.ok) {
    return view;
  }

  const { turnVersion: version, currentPosition } = next.state;
  const holder = currentPosition === null ? undefined : view.participants[currentPosition];

  return {
    ...view,
    passages: [
      ...view.passages,
      {
        id: added.passageId,
        authorId: author.userId,
        authorName: author.displayName,
        text: added.text.trim(),
        startsParagraph: added.startsParagraph,
        createdAt: now,
      },
    ],
    turn:
      holder === undefined
        ? { holderId: null, endsAt: null, version }
        : { holderId: holder.id, endsAt: now + TURN_WINDOW_MS, version },
  };
}

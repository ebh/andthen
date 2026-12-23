import type { StoryView } from "../../shared/api";
import { myUserId } from "./storyRules";

export type OpeningPlace =
  | { type: "new"; passageId: string }
  | { type: "after-mine"; passageId: string }
  | { type: "start" }
  | { type: "end" };

const FITS_ON_A_SCREEN = 2;
const NEW_FROM_TOP = 0.26;

export function firstNewPassageId(view: StoryView): string | null {
  const readTo = view.passages.findIndex(({ id }) => id === view.lastReadPassageId);
  if (readTo === -1) {
    return null;
  }
  const me = myUserId(view);

  return view.passages.slice(readTo + 1).find(({ authorId }) => authorId !== me)?.id ?? null;
}

export function openingPlace(view: StoryView): OpeningPlace {
  const newPassage = firstNewPassageId(view);
  if (newPassage !== null) {
    return { type: "new", passageId: newPassage };
  }
  if (view.passages.length <= FITS_ON_A_SCREEN) {
    return { type: "start" };
  }
  if (view.lastReadPassageId !== null) {
    return { type: "end" };
  }

  const me = myUserId(view);
  const mine = view.passages.findLastIndex(({ authorId }) => authorId === me);
  if (mine === -1) {
    return { type: "start" };
  }
  const next = view.passages[mine + 1];

  return next === undefined ? { type: "end" } : { type: "after-mine", passageId: next.id };
}

export function openingScroll({
  top,
  barHeight,
  viewportHeight,
  contentHeight,
}: {
  top: number;
  barHeight: number;
  viewportHeight: number;
  contentHeight: number;
}): number {
  const end = Math.max(0, contentHeight - viewportHeight);
  if (end <= top - barHeight - 24) {
    return end;
  }

  return Math.max(0, Math.min(end, top - viewportHeight * NEW_FROM_TOP));
}

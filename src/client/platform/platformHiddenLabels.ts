import type { HiddenReason } from "../logic/blocks";

export interface HiddenLabels {
  passage: (authorName: string, reason: HiddenReason) => string;
  opening: (reason: HiddenReason) => string;
}

const REASONS_IN_PASSAGE: Record<HiddenReason, string> = {
  blocked: "because you blocked them",
  blocksUnknown: "until your blocked users load",
  authorUnknown: "because its author isn’t known",
};

/** What a screen reader says for a blurred stand-in in a browser. It never holds the hidden text. */
export const hiddenLabels: HiddenLabels = {
  passage: (authorName, reason) => `Passage by ${authorName}, hidden ${REASONS_IN_PASSAGE[reason]}`,
  opening: (reason) =>
    reason === "blocked"
      ? "Opening passage, hidden because you blocked its author"
      : `Opening passage, hidden ${REASONS_IN_PASSAGE[reason]}`,
};

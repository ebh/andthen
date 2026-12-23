import type { HiddenReason } from "../logic/blocks";

export interface HiddenLabels {
  passage: (authorName: string, reason: HiddenReason) => string;
  opening: (reason: HiddenReason) => string;
}

const WHY_UNKNOWN: Record<Exclude<HiddenReason, "blocked">, string> = {
  blocksUnknown: "until your blocked users load",
  authorUnknown: "because its author isn’t known",
};

/** What a screen reader says in a browser for a passage that is hidden. It never holds the hidden text. */
export const hiddenLabels: HiddenLabels = {
  passage: (authorName, reason) =>
    reason === "blocked"
      ? `Hidden passage. You blocked ${authorName}. Show it once`
      : `Hidden passage, hidden ${WHY_UNKNOWN[reason]}. Show it once`,
  opening: (reason) =>
    reason === "blocked"
      ? "Opening passage, hidden because you blocked its author"
      : `Opening passage, hidden ${WHY_UNKNOWN[reason]}`,
};

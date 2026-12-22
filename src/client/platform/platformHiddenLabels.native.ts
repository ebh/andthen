import type { HiddenLabels } from "./platformHiddenLabels";

/** What a store app shows, and VoiceOver reads, in place of hidden text. It never holds that text. */
export const hiddenLabels: HiddenLabels = {
  passage: (authorName, reason) =>
    reason === "blocked" ? `Hidden: you blocked ${authorName}` : "Hidden passage",
  opening: () => "Hidden opening",
};

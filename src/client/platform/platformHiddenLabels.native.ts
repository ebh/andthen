import { OPENING_HIDDEN_TEXT, hiddenPassageText } from "../logic/blockMessages";
import type { HiddenLabels } from "./platformHiddenLabels";

/** VoiceOver reads the words that a store app shows in place of hidden text, so the two are one. */
export const hiddenLabels: HiddenLabels = {
  passage: hiddenPassageText,
  opening: () => OPENING_HIDDEN_TEXT,
};

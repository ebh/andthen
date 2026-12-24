// A longer run than this may be wider than a line. It is then broken, and can end lines below the caret.
const LONGEST_WORD = 30;

// A line can break beside any of these: Chinese, Japanese and Korean, the scripts that put no space
// between words, and emoji.
const BREAKS_ANYWHERE = String.raw`\u2E80-\u9FFF\uAC00-\uD7AF\uFF00-\uFFEF\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Extended_Pictographic}\p{Regional_Indicator}`;
// Accents, vowel signs, skin tones and joiners belong to the character before them.
const ATTACHED = String.raw`\p{M}\p{Emoji_Modifier}\u200D`;
const LETTERS = String.raw`(?:[^\s\-–—${BREAKS_ANYWHERE}${ATTACHED}][${ATTACHED}]*)*`;

const REST_OF_CHARACTER = new RegExp(
  String.raw`^(?:\u200D\p{Extended_Pictographic}|[${ATTACHED}])*`,
  "u",
);
const REST_OF_WORD = new RegExp(`^${LETTERS}[-–—]?`, "u");
const START_OF_WORD = new RegExp(`${LETTERS}$`, "u");
const HALF_A_CHARACTER = /^[\uDC00-\uDFFF]/u;

/**
 * The draft up to the caret and on to the end of the word it is in. A word that no longer fits
 * moves to the next line whole, and takes the caret with it.
 */
export function textToCaretWordEnd(draft: string, caret: number): string {
  const after = draft.slice(caret);
  const restOfCharacter = REST_OF_CHARACTER.exec(after)?.[0] ?? "";
  const before = draft.slice(0, caret) + restOfCharacter;
  // Only as much as can matter, as a search for the start of a long run is slow.
  const nearCaret = before.slice(-(LONGEST_WORD + 1)).replace(HALF_A_CHARACTER, "");
  const started = START_OF_WORD.exec(nearCaret)?.[0] ?? "";
  const rest = REST_OF_WORD.exec(after.slice(restOfCharacter.length))?.[0] ?? "";

  return started === "" || started.length + rest.length > LONGEST_WORD ? before : before + rest;
}

import type { ContentFilter } from "./contentFilter";
import { WORD_LIST } from "./wordList";

// Digits and symbols that stand in for letters. A "1" passes for two, so it is read both ways.
const LOOK_ALIKES: { [symbol: string]: string } = {
  "0": "o",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "@": "a",
  $: "s",
  "!": "i",
};

// A "!" at the end of a word is punctuation, so only one inside a word can stand for a letter.
const WORD_WITH_SYMBOLS = /(?:[\p{L}\p{N}@$]|!(?=[\p{L}\p{N}@$]))+/gu;

// A word that starts with something else and is all letters from there on, such as a count or a
// handle run into a word.
const LED_BY_A_NON_LETTER = /^\P{L}+\p{L}+$/u;

const LETTERS_AND_DIGITS = /[\p{L}\p{N}]+/gu;

// Three or more single letters with one dot, space or underscore between each.
const SPELLED_OUT = /(?<![\p{L}\p{N}])(?:\p{L}[. _]){2,}\p{L}(?![\p{L}\p{N}])/gu;

/**
 * Refuses a text holding a listed word or phrase as whole words, however its case and Unicode form
 * disguise it. `entries` are lowercase letters and single spaces.
 */
export function createWordListFilter(entries: readonly string[]): ContentFilter {
  const listed = wholeEntries(entries);

  return ({ text }) =>
    Promise.resolve(readings(text).some((reading) => listed.test(reading)) ? "refused" : "allowed");
}

export const wordListFilter = createWordListFilter(WORD_LIST);

// NFKC makes a non-breaking hyphen U+2010.
function wholeEntries(entries: readonly string[]): RegExp {
  const alternatives = entries.map((entry) => entry.replaceAll(" ", "[\\s_\\u2010-]+")).join("|");

  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives})(?![\\p{L}\\p{N}])`, "u");
}

function readings(text: string): string[] {
  const plain = fold(text);

  return [plain, trimDigits(plain)]
    .flatMap((base) => [base, readLookAlikes(base, "i"), readLookAlikes(base, "l")])
    .flatMap((reading) => [reading, joinSpelledOut(reading)]);
}

// Lowercase, without accents, soft hyphens or characters that take no room.
function fold(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .normalize("NFKD")
    .replaceAll(/[\p{M}\p{Default_Ignorable_Code_Point}]/gu, "");
}

function trimDigits(text: string): string {
  return text.replaceAll(LETTERS_AND_DIGITS, (word) =>
    /\p{L}/u.test(word) ? word.replaceAll(/^\p{N}+|\p{N}+$/gu, "") : word,
  );
}

function readLookAlikes(text: string, one: "i" | "l"): string {
  return text.replaceAll(WORD_WITH_SYMBOLS, (word) =>
    /\p{L}/u.test(word) && !LED_BY_A_NON_LETTER.test(word)
      ? Array.from(word, (symbol) => (symbol === "1" ? one : (LOOK_ALIKES[symbol] ?? symbol))).join(
          "",
        )
      : word,
  );
}

function joinSpelledOut(text: string): string {
  return text.replaceAll(SPELLED_OUT, (letters) => letters.replaceAll(/[. _]/g, ""));
}

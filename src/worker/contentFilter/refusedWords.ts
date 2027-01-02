import { MAX_PASSAGE_LENGTH } from "../../shared/validation";
import type { ContentFilter, FilteredTextType } from "./contentFilter";

const WORD = /\S+/g;

// The longest text searched, as the filter folds it. One of the 280 graphemes allowed can fold to
// many characters, and each part asked about then costs as much CPU time as a much longer text.
const MAX_SEARCHED_LENGTH = 2 * MAX_PASSAGE_LENGTH;

/**
 * The shortest run of whole words in a refused text that the filter refuses by itself, as its
 * writer typed them. Null when it can't tell which, or the text is too costly to search. The filter says only yes or no, over a folded
 * copy of the text, so the words are found by asking it about parts: by halves, for the shortest
 * refused start and then for the shortest refused end of that.
 */
export async function refusedWords(
  filter: ContentFilter,
  type: FilteredTextType,
  text: string,
): Promise<string | null> {
  if (text.normalize("NFKC").length > MAX_SEARCHED_LENGTH) {
    return null;
  }

  const words = Array.from(text.matchAll(WORD), ({ 0: word, index }) => ({
    start: index,
    end: index + word.length,
  }));
  const isRefused = async (from: number, to: number): Promise<boolean> =>
    (await filter({ type, text: text.slice(words[from]?.start, words[to]?.end) })) === "refused";

  const last = await firstThat(0, words.length - 1, (to) => isRefused(0, to));
  const length = await firstThat(0, last, (extra) => isRefused(last - extra, last));
  const first = last - length;

  // A refusal can be lost as words are added, as when letters spelled out run on, so the answer is
  // asked about once more.
  return (await isRefused(first, last)) ? text.slice(words[first]?.start, words[last]?.end) : null;
}

// The first number from `low` to `high` that `holds`, taking it that every one after it does too
// and that `high` does.
async function firstThat(
  low: number,
  high: number,
  holds: (value: number) => Promise<boolean>,
): Promise<number> {
  if (low >= high) {
    return low;
  }
  const middle = Math.floor((low + high) / 2);

  return (await holds(middle)) ? firstThat(low, middle, holds) : firstThat(middle + 1, high, holds);
}

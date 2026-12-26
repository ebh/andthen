/** Short enough that a mail app is unlikely to wrap a quoted line into one with no `>` before it. */
const QUOTE_WIDTH = 40;

const LINE_BREAK = /\r\n|[\n\r\f\u0085\u2028\u2029]/u;

// A line that fits, else up to its last space that does, else a word cut to the width.
const QUOTE_PIECE = new RegExp(
  `.{1,${QUOTE_WIDTH.toString()}}$|.{0,${(QUOTE_WIDTH - 1).toString()}} |.{${QUOTE_WIDTH.toString()}}`,
  "gu",
);

/**
 * Text a person typed, as lines that each start with `> ` and are short enough not to wrap. Control
 * and direction-changing characters are dropped and runs of space become one, so it can't pass for
 * anything around it.
 */
export function quoted(text: string): string[] {
  return text.split(LINE_BREAK).flatMap((line) => {
    const clean = line.replaceAll(/\s+/gu, " ").replaceAll(/[\p{Cc}\p{Bidi_Control}]/gu, "");

    return (clean.match(QUOTE_PIECE) ?? [""]).map((piece) => `> ${piece}`);
  });
}

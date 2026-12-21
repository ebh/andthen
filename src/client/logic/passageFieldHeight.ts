/** Wider than an average serif letter at the story's size, so a guess never clips a line. */
const AVERAGE_CHARACTER_WIDTH_RATIO = 0.55;

/**
 * How tall a passage field should be at least, in lines. A web `textarea` does not grow with its
 * text, so the field takes a minimum height from this guess and a phone's `TextInput` grows past it.
 * It never returns less than `minimumLines`, and counts an empty line as a line.
 */
export function passageFieldLines(
  text: string,
  fieldWidth: number,
  fontSize: number,
  minimumLines: number,
): number {
  const charactersPerLine = Math.max(
    1,
    Math.floor(fieldWidth / (fontSize * AVERAGE_CHARACTER_WIDTH_RATIO)),
  );
  const lines = text
    .split("\n")
    .reduce((total, line) => total + Math.max(1, Math.ceil(line.length / charactersPerLine)), 0);

  return Math.max(minimumLines, lines + 1);
}

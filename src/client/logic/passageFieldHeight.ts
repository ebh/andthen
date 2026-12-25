export interface PassageType {
  fontSize: number;
  lineHeight: number;
}

/** The size of a passage's text, the same in the field as in `StoryText`. */
export function passageType(isWide: boolean): PassageType {
  return isWide ? { fontSize: 24, lineHeight: 36 } : { fontSize: 20, lineHeight: 32 };
}

/** Smaller than the story, whose letters look smaller than the interface font's at the same size. */
export function placeholderFontSize(isWide: boolean): number {
  return isWide ? 20 : 17;
}

/** Wider than an average serif letter at the story's size, so a guess never clips a line. */
const AVERAGE_CHARACTER_WIDTH_RATIO = 0.55;

/**
 * For a browser whose `textarea` cannot grow with its text. It never returns less than
 * `minimumLines`, and leaves a line to spare.
 */
export function passageFieldLines(
  text: string,
  fieldWidth: number,
  fontSize: number,
  minimumLines: number,
): number {
  return Math.max(minimumLines, wrappedLines(text, fieldWidth, fontSize) + 1);
}

/** A guess at the lines `text` takes up. It counts an empty line as a line. */
export function wrappedLines(text: string, fieldWidth: number, fontSize: number): number {
  const charactersPerLine = Math.max(
    1,
    Math.floor(fieldWidth / (fontSize * AVERAGE_CHARACTER_WIDTH_RATIO)),
  );

  return text
    .split("\n")
    .reduce((total, line) => total + Math.max(1, Math.ceil(line.length / charactersPerLine)), 0);
}

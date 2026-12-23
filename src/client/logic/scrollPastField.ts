import { wrappedLines } from "./passageFieldHeight";

export interface Extent {
  top: number;
  bottom: number;
}

export interface WrittenField extends Extent {
  width: number;
  text: string;
  caret: number;
  /** As drawn, so with the reader's own text size applied. */
  fontSize: number;
  lineHeight: number;
}

/**
 * How far to scroll so that a writer at the end of the text sees the whole of `target`, and a writer
 * further up sees the line they are on. The caret's line never leaves the top.
 *
 * Neither React Native nor a browser says where the caret of a text area is drawn, so its line is
 * judged from the text before it.
 */
export function scrollPastField(visible: Extent, target: Extent, field: WrittenField): number {
  const caretLine = caretLineIn(field);

  const wantedBottom = caretLine.isNearEnd
    ? target.bottom
    : Math.min(target.bottom, caretLine.bottom + field.lineHeight);
  const roomAboveCaret = Math.max(0, caretLine.top - visible.top);

  return Math.max(0, Math.min(wantedBottom - visible.bottom, roomAboveCaret));
}

/** Whether any of the caret's line shows. A writer whose caret is out of sight has scrolled away to reread. */
export function caretLineShows(visible: Extent, field: WrittenField): boolean {
  const { top, bottom } = caretLineIn(field);

  return top < visible.bottom && bottom > visible.top;
}

function caretLineIn(field: WrittenField): Extent & { isNearEnd: boolean } {
  const lineCount = wrappedLines(field.text, field.width, field.fontSize);
  const textBeforeCaret = field.text.slice(0, field.caret);
  const linesToCaret = wrappedLines(textBeforeCaret, field.width, field.fontSize);

  const drawnLineHeight = (field.bottom - field.top) / lineCount;
  const top = field.top + (linesToCaret - 1) * drawnLineHeight;

  return { top, bottom: top + drawnLineHeight, isNearEnd: lineCount - linesToCaret < 2 };
}

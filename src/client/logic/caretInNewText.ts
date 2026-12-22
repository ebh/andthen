/**
 * Where the caret is after code has replaced a field's text. iOS keeps the caret's distance from the
 * end and reports nothing. A distance longer than the new text puts the caret at the end.
 */
export function caretInNewText(before: { draft: string; caret: number }, draft: string): number {
  const kept = draft.length - (before.draft.length - before.caret);

  return kept < 0 ? draft.length : kept;
}

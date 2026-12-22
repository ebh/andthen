export interface ScrollPosition {
  y: number;
  viewportHeight: number;
}

/** On a phone, with nothing written and the composer below the screen, the one action is to go and write. */
export function showWriteButton(options: {
  wide: boolean;
  composerBelowScreen: boolean;
  draft: string;
}): boolean {
  return !options.wide && options.composerBelowScreen && options.draft.trim() === "";
}

/**
 * The write button shows while the composer, the last thing in the story column, is below the
 * screen. `columnHeight` is the column's own height, not the scrolled content's: a short page is
 * stretched to fill the screen, and iOS starts it scrolled up by the header's height, so the empty
 * space under the composer would count as page below the screen.
 */
export function composerBelowScreen(
  position: ScrollPosition,
  { columnHeight, composerHeight }: { columnHeight: number; composerHeight: number },
): boolean {
  const hiddenBelow = columnHeight - (position.y + position.viewportHeight);

  return position.viewportHeight > 0 && hiddenBelow > composerHeight;
}

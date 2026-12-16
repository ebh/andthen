export interface ScrollPosition {
  y: number;
  viewportHeight: number;
  contentHeight: number;
}

/** On a phone, with nothing written and the composer below the screen, the one action is to go and write. */
export function showWriteButton(options: {
  wide: boolean;
  composerBelowScreen: boolean;
  draft: string;
}): boolean {
  return !options.wide && options.composerBelowScreen && options.draft.trim() === "";
}

/** The write button shows while the composer, the last thing on the page, is below the screen. */
export function composerBelowScreen(position: ScrollPosition, composerHeight: number): boolean {
  const hiddenBelow = position.contentHeight - (position.y + position.viewportHeight);

  return position.viewportHeight > 0 && hiddenBelow > composerHeight;
}

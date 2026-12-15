export interface ScrollPosition {
  y: number;
  viewportHeight: number;
  contentHeight: number;
}

/** The write button shows while the composer, the last thing on the page, is below the screen. */
export function composerBelowScreen(position: ScrollPosition, composerHeight: number): boolean {
  const hiddenBelow = position.contentHeight - (position.y + position.viewportHeight);

  return position.viewportHeight > 0 && hiddenBelow > composerHeight;
}

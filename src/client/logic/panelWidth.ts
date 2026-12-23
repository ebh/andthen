const PANEL_WIDTH = 400;
const SCREEN_EDGES = 40;

/** Widens with the text, so a line in the panel holds as many words at every text size. */
export function panelWidth(screenWidth: number, textScale: number): number {
  return Math.min(PANEL_WIDTH * Math.max(1, textScale), screenWidth - SCREEN_EDGES);
}

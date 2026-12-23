export type StoryLayoutKind = "phone" | "pad" | "desk";

export type PanelPlace = "beside" | "instead" | "over";

export interface StoryLayout {
  kind: StoryLayoutKind;
  sideRoom: number;
  panel: PanelPlace;
  largeText: boolean;
  narrowPhone: boolean;
  /** The room for the writing bar's buttons: "tight" closes their gaps, "least" also drops a caption. */
  barRoom: "full" | "tight" | "least";
}

interface Screen {
  isWeb: boolean;
  width: number;
  height: number;
  textScale: number;
}

export const RAIL_WIDTH = 272;
export const STORY_COLUMN = 600;
export const MARGIN_GAP = 32;
export const MARGIN_WIDTH = 144;

const PAD_MIN_WIDTH = 768;
// A phone on its side is as wide as a small tablet, but nowhere near as tall.
const PAD_MIN_HEIGHT = 500;
const DESK_MIN_WIDTH = 960;
const PAGE_MAX_WIDTH = 1400;
const PANEL_BESIDE_MIN_WIDTH = 1600;
const PANEL_INSTEAD_MIN_WIDTH = 1272;
const LARGE_TEXT = 1.2;
const NARROW_PHONE_MAX_WIDTH = 380;
const FULL_BAR_MIN_WIDTH = 390;
const TIGHT_BAR_MIN_WIDTH = 375;

export function storyLayout({ isWeb, width, height, textScale }: Screen): StoryLayout {
  return {
    kind: layoutKind(isWeb, width, height),
    sideRoom: Math.max(0, (width - PAGE_MAX_WIDTH) / 2),
    panel: panelPlace(width),
    largeText: textScale > LARGE_TEXT,
    narrowPhone: !isWeb && Math.min(width, height) <= NARROW_PHONE_MAX_WIDTH,
    barRoom: barRoom(width),
  };
}

function barRoom(width: number): StoryLayout["barRoom"] {
  if (width >= FULL_BAR_MIN_WIDTH) {
    return "full";
  }

  return width >= TIGHT_BAR_MIN_WIDTH ? "tight" : "least";
}

function layoutKind(isWeb: boolean, width: number, height: number): StoryLayoutKind {
  if (isWeb && width >= DESK_MIN_WIDTH) {
    return "desk";
  }

  return width >= PAD_MIN_WIDTH && height >= PAD_MIN_HEIGHT ? "pad" : "phone";
}

/** How wide a desk draws the column that says who wrote what. */
export function columnWidth(panel: PanelPlace): number {
  return panel === "over" ? 320 : 264;
}

function panelPlace(width: number): PanelPlace {
  if (width >= PANEL_BESIDE_MIN_WIDTH) {
    return "beside";
  }

  return width >= PANEL_INSTEAD_MIN_WIDTH ? "instead" : "over";
}

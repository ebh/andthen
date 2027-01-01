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
export const RAIL_EDGE = 36;
export const RAIL_TOP = 30;
export const PAGE_EDGE = 20;
export const STORY_COLUMN = 600;
export const MARGIN_GAP = 32;
export const MARGIN_WIDTH = 144;

const DESK_TOP = 40;
const WORDMARK_TOP_IN_BAR = 8;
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
// Under this, a docked action with several lines of words leaves a focused field no room over it.
const ROOMY_DOCK_MIN_HEIGHT = 400;
const ROOMY_DOCK_MIN_HEIGHT_WITH_LONG_ERROR = 460;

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

/**
 * Whether a window has too little height to be a tablet's.
 */
export function isShortForPad(height: number): boolean {
  return height < PAD_MIN_HEIGHT;
}

/**
 * Whether a docked action has to keep to its button and its error, with the rest in the part of the
 * page that scrolls. `roomHeight` is the height of the screen above the on-screen keyboard, and a
 * long error is one of several sentences.
 */
export function isDockCrowded(
  { largeText }: StoryLayout,
  roomHeight: number,
  hasLongError: boolean,
): boolean {
  const roomyFrom = hasLongError ? ROOMY_DOCK_MIN_HEIGHT_WITH_LONG_ERROR : ROOMY_DOCK_MIN_HEIGHT;

  return largeText || roomHeight < roomyFrom;
}

/**
 * Where the wordmark stands in a browser: at the top of the rail, or in the bar of a page with none.
 * The home page puts its own there too, so it holds still as a reader goes between a story and home.
 */
export function wordmarkPlace({ kind, sideRoom }: StoryLayout): { left: number; top: number } {
  return kind === "desk"
    ? { left: sideRoom + RAIL_EDGE, top: RAIL_TOP }
    : { left: PAGE_EDGE, top: WORDMARK_TOP_IN_BAR };
}

/** The room a page leaves above its text: for the bar, or on a desk, which has none, a set height. */
export function topRoomFor({ kind }: StoryLayout, barHeight: number): number {
  return kind === "desk" ? DESK_TOP : barHeight;
}

/** The room a page leaves at its sides, which on a desk holds the rail. */
export function pageSides({ kind, sideRoom }: StoryLayout): { left: number; right: number } {
  return kind === "desk"
    ? { left: RAIL_WIDTH + sideRoom + PAGE_EDGE, right: PAGE_EDGE + sideRoom }
    : { left: PAGE_EDGE, right: PAGE_EDGE };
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

  return width >= PAD_MIN_WIDTH && !isShortForPad(height) ? "pad" : "phone";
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

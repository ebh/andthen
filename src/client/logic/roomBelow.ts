import type { Dock } from "./storyDock";

interface PageFoot {
  inPage: boolean;
  composing: boolean;
  wide: boolean;
  dock: Dock["type"];
  covered: number;
  keyboard: number;
  /** The system's own strip at the bottom of the screen. */
  inset: number;
  textScale: number;
}

const MESSAGE_EDGES = 40;
const MESSAGE_LINES = 2 * 20;

/** The room under the end of the story, so that neither the dock nor a message lies over the end. */
export function roomBelow(foot: PageFoot): number {
  const { inPage, composing, wide, dock, covered, keyboard, inset, textScale } = foot;
  const message = MESSAGE_EDGES + MESSAGE_LINES * textScale;
  const forMessage = inset + message;
  if (inPage) {
    return Math.max(forMessage, composing && dock === "go" ? 110 : 80);
  }

  const atLeast = composing && !wide ? 84 : 40;

  if (dock === "write" || dock === "author") {
    return Math.max(covered, atLeast) + keyboard + 28;
  }

  return Math.max(Math.max(covered, atLeast) + keyboard + Math.max(60, message), forMessage);
}

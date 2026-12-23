import type { Dock } from "./storyDock";

interface PageFoot {
  inPage: boolean;
  composing: boolean;
  wide: boolean;
  dock: Dock["type"];
  covered: number;
  keyboard: number;
}

export function roomBelow({ inPage, composing, wide, dock, covered, keyboard }: PageFoot): number {
  if (inPage) {
    return composing ? (dock === "go" ? 110 : 70) : 80;
  }

  const atLeast = composing && !wide ? 84 : 40;

  return Math.max(covered, atLeast) + keyboard + (dock === "write" || dock === "author" ? 28 : 60);
}

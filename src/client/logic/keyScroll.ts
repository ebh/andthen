import type { ScrollPosition } from "./barHiding";

/** Kept from the last screenful, so the reader finds their line. */
const OVERLAP = 72;

/** How far a key that scrolls a page moves it, or null for any other key. */
export function keyScroll(
  key: string,
  { y, viewportHeight, contentHeight }: ScrollPosition,
): number | null {
  const screenful = Math.max(viewportHeight - OVERLAP, viewportHeight / 2);
  switch (key) {
    case "PageUp":
      return -screenful;
    case "PageDown":
      return screenful;
    case "Home":
      return -y;
    case "End":
      return contentHeight - viewportHeight - y;
    default:
      return null;
  }
}

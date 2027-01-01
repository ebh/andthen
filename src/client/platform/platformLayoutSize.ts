import { useSyncExternalStore } from "react";

/**
 * The window's size with no on-screen keyboard taken off it, so that a page is not rearranged
 * while somebody types. A browser's `useWindowDimensions` reads `visualViewport`, which the
 * keyboard shrinks. Both sides are read from one place, so that a turned device never has the new
 * one of them beside the old other.
 */
export function useLayoutSize(): { width: number; height: number } {
  const width = useSyncExternalStore(followWindowSize, readLayoutWidth);
  const height = useSyncExternalStore(followWindowSize, readLayoutHeight);

  return { width, height };
}

function followWindowSize(changed: () => void): () => void {
  window.addEventListener("resize", changed);

  return () => {
    window.removeEventListener("resize", changed);
  };
}

function readLayoutWidth(): number {
  return document.documentElement.clientWidth;
}

function readLayoutHeight(): number {
  return document.documentElement.clientHeight;
}

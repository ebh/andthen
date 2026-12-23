import type { PageScroller } from "../services/pageScroller";

/** A store app has no document to listen to, and draws nothing beside the story for a wheel to turn over. */
export function createScrollKeys(_scroller: PageScroller): (page: unknown) => void {
  return () => undefined;
}

export function passWheelOn(_event: unknown, _scroller: PageScroller): void {}

export interface ReturnScroll {
  /** Sends a page to its place as it comes up, so far as it is long enough. Only the first call counts. */
  attach: (scrollTo: (y: number) => void) => void;
  /** Hears how far down the page goes, and sends it to its place again if it had stopped short. */
  sized: (end: number, scrollTo: (y: number) => void) => void;
  /** Whether a scroll to `y` was the reader's own. Once one is, the page is left where they put it. */
  isReaders: (y: number, end: number) => boolean;
  /** The reader has taken over, so the page stays where it is. */
  stop: () => void;
}

// The two ways to measure a page can round differently.
const SAME_WITHIN = 2;

/**
 * Takes a page back to where its reader left it. The page can be short at first, while part of it
 * loads, and a browser then stops at its end, so the place is kept until the page is long enough.
 */
export function createReturnScroll(place: number): ReturnScroll {
  let goingTo: number | null = place > 0 ? place : null;
  let attached = false;
  let knownEnd: number | null = null;

  return {
    attach(scrollTo) {
      if (goingTo !== null && !attached) {
        scrollTo(goingTo);
      }
      attached = true;
    },
    sized(end, scrollTo) {
      if (goingTo === null) {
        return;
      }

      knownEnd = end;
      scrollTo(goingTo);
      if (end >= goingTo) {
        goingTo = null;
      }
    },
    isReaders(y, end) {
      if (goingTo === null) {
        return true;
      }
      // A browser scrolls by itself when a page grows above what it shows. `sized` hears of that next.
      if (knownEnd === null || !isSame(end, knownEnd) || isSame(y, Math.min(goingTo, end))) {
        return false;
      }

      goingTo = null;

      return true;
    },
    stop() {
      goingTo = null;
    },
  };
}

function isSame(a: number, b: number): boolean {
  return Math.abs(a - b) <= SAME_WITHIN;
}

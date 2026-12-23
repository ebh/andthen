import type { ScrollPosition } from "../logic/barHiding";

export interface PageScroller {
  attach: (node: unknown) => void;
  moved: (change: Partial<ScrollPosition>) => ScrollPosition;
  position: () => ScrollPosition;
  /** Where the page is, or will be once the scroll it was asked for ends. */
  headingTo: () => number;
  scrollTo: (y: number, animated: boolean) => void;
  /** Holds the page where it is for a moment against a scroll nobody asked for. */
  stay: () => void;
  grabbed: () => void;
  isInHand: () => boolean;
  isScrollingItself: () => boolean;
}

interface Scrollable {
  scrollTo: (options: { y: number; animated: boolean }) => void;
}

const ARRIVED_WITHIN = 2;
// No event says that a scroll the page asked for has ended.
const LONGEST_SCROLL_MS = 900;
const STAYS_FOR_MS = 500;

export function createPageScroller(): PageScroller {
  let view: Scrollable | null = null;
  let position: ScrollPosition = { y: 0, viewportHeight: 0, contentHeight: 0 };
  let goingTo: { y: number; until: number } | null = null;
  let staying: { y: number; until: number } | null = null;

  let inHand = false;

  const end = (): number => Math.max(0, position.contentHeight - position.viewportHeight);
  const isWhereSent = (): boolean =>
    goingTo !== null && Math.abs(position.y - Math.min(goingTo.y, end())) <= ARRIVED_WITHIN;

  return {
    attach(node) {
      view = isScrollable(node) ? node : null;
    },
    moved(change) {
      position = { ...position, ...change };
      if (staying !== null && Date.now() < staying.until && position.y !== staying.y) {
        position = { ...position, y: staying.y };
        view?.scrollTo({ y: staying.y, animated: false });
      }
      if (goingTo !== null && isWhereSent()) {
        goingTo = { ...goingTo, until: Math.min(goingTo.until, Date.now() + 50) };
      }

      return position;
    },
    position: () => position,
    headingTo: () =>
      goingTo !== null && Date.now() < goingTo.until ? Math.min(goingTo.y, end()) : position.y,
    scrollTo(y, animated) {
      const target = Math.max(0, y);
      inHand = false;
      staying = null;
      goingTo = { y: target, until: Date.now() + (animated ? LONGEST_SCROLL_MS : 100) };
      if (!animated) {
        // A page reports a jump only after it has been drawn with the old place.
        position = { ...position, y: Math.min(target, end()) };
      }
      view?.scrollTo({ y: target, animated });
    },
    stay() {
      staying = { y: position.y, until: Date.now() + STAYS_FOR_MS };
    },
    grabbed() {
      inHand = true;
      staying = null;
      goingTo = null;
    },
    isInHand: () => inHand,
    // A busy browser can report a jump long after it was asked for.
    isScrollingItself: () => goingTo !== null && (Date.now() < goingTo.until || isWhereSent()),
  };
}

function isScrollable(node: unknown): node is Scrollable {
  return (
    typeof node === "object" &&
    node !== null &&
    "scrollTo" in node &&
    typeof node.scrollTo === "function"
  );
}

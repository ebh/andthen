export interface BarHiding {
  hidden: boolean;
  edge: number;
}

export interface ScrollPosition {
  y: number;
  viewportHeight: number;
  contentHeight: number;
}

const DEAD_ZONE = 24;
const MIN_SCROLL = 120;

export const BAR_SHOWN: BarHiding = { hidden: false, edge: 0 };

export function afterScroll(
  bar: BarHiding,
  { y, viewportHeight, contentHeight }: ScrollPosition,
): BarHiding {
  const end = contentHeight - viewportHeight;
  // Past the end the page is only bouncing.
  const at = Math.min(y, end);
  if (end < MIN_SCROLL || at < DEAD_ZONE || at > end - DEAD_ZONE) {
    return { hidden: false, edge: at };
  }

  const movesOn = bar.hidden ? at > bar.edge : at < bar.edge;
  if (movesOn) {
    return { ...bar, edge: at };
  }

  return Math.abs(at - bar.edge) > DEAD_ZONE ? { hidden: !bar.hidden, edge: at } : bar;
}

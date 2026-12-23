interface CaretScroll {
  caret: { top: number; bottom: number };
  scrolledTo: number;
  viewportHeight: number;
  covered: { top: number; bottom: number };
  below: number;
}

// A screen moves by whole pixels, so a page rests up to one short of where it was sent.
const ROUNDING = 1;

export function caretScroll({
  caret,
  scrolledTo,
  viewportHeight,
  covered,
  below,
}: CaretScroll): number | null {
  const lineHeight = caret.bottom - caret.top;
  const visibleTop = scrolledTo + covered.top;
  const visibleBottom = scrolledTo + viewportHeight - covered.bottom;
  // The line above the caret shows too, where there is room for it.
  const lineAbove = visibleBottom - visibleTop < 2 * lineHeight ? 0 : lineHeight;
  const highest = caret.top - covered.top - lineAbove;

  if (caret.bottom + below > visibleBottom + ROUNDING) {
    return Math.max(0, Math.min(highest, caret.bottom + below + covered.bottom - viewportHeight));
  }

  return caret.top < visibleTop ? Math.max(0, highest) : null;
}

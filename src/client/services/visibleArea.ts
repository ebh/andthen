import { createStore, type Store } from "./store";

export interface VisibleArea {
  top: number;
  height: number;
}

export interface VisibleAreaEnvironment {
  viewport: Pick<
    VisualViewport,
    "offsetTop" | "height" | "scale" | "addEventListener" | "removeEventListener"
  > | null;
  pageHeight: () => number;
  isPageScrolled: () => boolean;
  /** Whatever has the focus, compared by identity. */
  focusedField: () => unknown;
  resetPageScroll: () => void;
  /** Runs once the page has been laid out in the new area. */
  showFocusedField: () => void;
}

const ZOOM_ROUNDING = 4;

/**
 * Null while the whole page shows. A phone's browser keeps laying the page out behind its keyboard,
 * and in Safari behind its toolbar, and says which part shows only through `visualViewport`. Safari
 * also scrolls the whole page to bring a field into view, and leaves it there, so each change puts it
 * back: a page scrolls inside itself (`PageScroll`). That undoes Safari's work, so the field has to be
 * shown again.
 *
 * A pinch zoom shrinks `visualViewport` too. The page must not follow that, or the reader could not
 * pan, so only the keyboard resizes a zoomed page, and nothing scrolls it back.
 */
export function createVisibleArea({
  viewport,
  pageHeight,
  isPageScrolled,
  focusedField,
  resetPageScroll,
  showFocusedField,
}: VisibleAreaEnvironment): Store<VisibleArea | null> {
  const area = createStore<VisibleArea | null>(null, () => {
    viewport?.addEventListener("resize", read);
    viewport?.addEventListener("scroll", read);
    read();

    return () => {
      viewport?.removeEventListener("resize", read);
      viewport?.removeEventListener("scroll", read);
    };
  });

  let shownField: unknown = null;

  function read(): void {
    if (viewport === null) {
      return;
    }

    const isZoomed = Math.abs(viewport.scale - 1) > 0.01;
    const wasScrolled = !isZoomed && isPageScrolled();
    if (!isZoomed) {
      resetPageScroll();
    }

    const previous = area.getSnapshot();
    const { offsetTop: top, height, scale } = viewport;
    const next = isZoomed ? zoomedArea(previous, height * scale) : visibleArea({ top, height });
    if (next?.top !== previous?.top || next?.height !== previous?.height) {
      area.update(() => next);
    }

    // The top changes as the writer pans, and they may have scrolled the field away to reread.
    const field = focusedField();
    const mayBeHidden = next?.height !== previous?.height || wasScrolled || field !== shownField;
    if (next !== null && !isZoomed && mayBeHidden) {
      shownField = field;
      showFocusedField();
    }
  }

  function visibleArea(shown: VisibleArea): VisibleArea | null {
    return pageHeight() - shown.height < 1 ? null : shown;
  }

  // The keyboard can open or close during a zoom. What shows is that many times smaller, so its height
  // times the scale says how much would show without the zoom, give or take a rounding.
  function zoomedArea(previous: VisibleArea | null, unzoomedHeight: number): VisibleArea | null {
    const height = Math.round(unzoomedHeight);
    if (pageHeight() - height < ZOOM_ROUNDING) {
      return null;
    }

    return previous !== null && Math.abs(previous.height - height) < ZOOM_ROUNDING
      ? previous
      : { top: previous?.top ?? 0, height };
  }

  return area;
}

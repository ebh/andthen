import type { RefObject } from "react";
import { useContext, useState } from "react";

import {
  caretLineShows,
  scrollPastField,
  type Extent,
  type WrittenField,
} from "../../client/logic/scrollPastField";
import { PageScrollContext } from "./PageScrollContext";

interface TargetLayout {
  nativeEvent: { layout: { height: number } };
}

/** `onTargetLayout` goes on the target, the rest on the passage field in it. */
interface KeyboardClearance {
  onFocus: () => void;
  onBlur: () => void;
  onType: (text: string) => void;
  onCaretMove: (caret: number) => void;
  onTargetLayout: (event: TargetLayout, text: string) => void;
}

/** The browser brings the caret into view itself, but not the button under the field. */
export function useKeepAboveKeyboard(target: RefObject<unknown>): KeyboardClearance {
  const page = useContext(PageScrollContext);
  const [clearance] = useState(() => keepInView(page, target));

  return clearance;
}

/** No on-screen keyboard is this short, and no browser toolbar is this tall. */
const SHORTEST_KEYBOARD = 120;

function keepInView(page: RefObject<unknown>, target: RefObject<unknown>): KeyboardClearance {
  let stopFollowing: (() => void) | null = null;
  let pageWidth = 0;
  let pageHeight = 0;
  let targetHeight = 0;

  function onFocus(): void {
    onBlur();
    if (!(page.current instanceof HTMLElement)) {
      return;
    }

    pageWidth = page.current.clientWidth;
    pageHeight = page.current.clientHeight;
    const resized = new ResizeObserver(([entry]) => {
      if (entry !== undefined) {
        const { clientWidth, clientHeight } = entry.target;
        followPageSize(clientWidth, clientHeight);
      }
    });
    resized.observe(page.current);
    // The browser places the caret just after the focus.
    const caretPlaced = setTimeout(() => {
      if (isKeyboardOpen() || !caretShows(pageHeight)) {
        scrollTargetIntoView();
      }
    }, 0);
    stopFollowing = () => {
      resized.disconnect();
      clearTimeout(caretPlaced);
    };
  }

  function onBlur(): void {
    stopFollowing?.();
    stopFollowing = null;
  }

  // A writer who has scrolled up to reread is left there: they did not change the page. Turning the phone
  // wraps the page's text anew, so where the caret was before says nothing, and they are taken to it.
  function followPageSize(nextWidth: number, nextHeight: number): void {
    // A field that unmounts with the focus gets no blur event.
    if (target.current === null) {
      onBlur();
      return;
    }

    const turned = nextWidth !== pageWidth;
    const previousHeight = pageHeight;
    pageWidth = nextWidth;
    pageHeight = nextHeight;
    if (turned || (pageHeight !== previousHeight && caretShows(previousHeight))) {
      scrollTargetIntoView();
    }
  }

  // The browser also reports a layout when the target only moves, as it does while the writer scrolls
  // up to reread. A slow phone can report the last line's growth after that scroll has begun.
  function onTargetLayout(event: TargetLayout): void {
    const { height } = event.nativeEvent.layout;
    const growth = height - targetHeight;
    targetHeight = height;
    if (growth > 0 && caretShows(pageHeight + growth)) {
      scrollIfFollowing();
    }
  }

  function scrollIfFollowing(): void {
    if (stopFollowing !== null) {
      scrollTargetIntoView();
    }
  }

  function caretShows(height: number): boolean {
    const field = writtenField();

    return (
      field !== null &&
      page.current instanceof HTMLElement &&
      caretLineShows(visibleIn(page.current, height), field)
    );
  }

  function scrollTargetIntoView(): void {
    const field = writtenField();
    if (
      field !== null &&
      page.current instanceof HTMLElement &&
      target.current instanceof HTMLElement
    ) {
      const visible = visibleIn(page.current, page.current.clientHeight);
      const distance = scrollPastField(visible, target.current.getBoundingClientRect(), field);
      if (distance > 0) {
        // Safari on a phone applies a `scrollBy` twice while a field has the caret.
        page.current.scrollTop += distance;
      }
    }
  }

  return {
    onFocus,
    onBlur,
    onType: scrollIfFollowing,
    // Not used: a browser reports a selection, but not a caret that only moves, so the caret is read
    // from the field.
    onCaretMove: () => undefined,
    onTargetLayout,
  };
}

function isKeyboardOpen(): boolean {
  const viewport = "visualViewport" in window ? window.visualViewport : null;

  return (
    viewport !== null &&
    document.body.clientHeight - viewport.height * viewport.scale > SHORTEST_KEYBOARD
  );
}

function visibleIn(page: HTMLElement, height: number): Extent {
  const { top } = page.getBoundingClientRect();

  return { top, bottom: top + height };
}

function writtenField(): WrittenField | null {
  const field = document.activeElement;
  if (!(field instanceof HTMLTextAreaElement)) {
    return null;
  }

  const { top, bottom, width } = field.getBoundingClientRect();
  const { fontSize, lineHeight } = getComputedStyle(field);

  return {
    top,
    bottom,
    width,
    text: field.value,
    caret: field.selectionEnd,
    fontSize: Number.parseFloat(fontSize),
    lineHeight: Number.parseFloat(lineHeight),
  };
}

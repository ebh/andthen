import type { RefObject } from "react";
import { useContext, useState } from "react";

import {
  caretLineShows,
  scrollPastField,
  type Extent,
  type WrittenField,
} from "../../client/logic/scrollPastField";
import type { Store } from "../../client/services/store";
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

/**
 * The browser brings the caret into view itself, but it does not know of a bar that floats over the
 * page. `clearanceBelow` holds that bar's height.
 */
export function useKeepAboveKeyboard(
  target: RefObject<unknown>,
  clearanceBelow?: Store<number>,
): KeyboardClearance {
  const page = useContext(PageScrollContext);
  const [clearance] = useState(() => keepAboveBar(page, target, clearanceBelow));

  return clearance;
}

/** No on-screen keyboard is this short, and no browser toolbar is this tall. */
const SHORTEST_KEYBOARD = 120;

function keepAboveBar(
  page: RefObject<unknown>,
  target: RefObject<unknown>,
  clearanceBelow: Store<number> | undefined,
): KeyboardClearance {
  let stopFollowing: (() => void) | null = null;
  let pageWidth = 0;
  let pageHeight = 0;
  let clearance = 0;
  let targetHeight = 0;

  function onFocus(): void {
    onBlur();
    if (!(page.current instanceof HTMLElement)) {
      return;
    }

    pageWidth = page.current.clientWidth;
    pageHeight = page.current.clientHeight;
    clearance = clearanceBelow?.getSnapshot() ?? 0;
    const resized = new ResizeObserver(([entry]) => {
      if (entry !== undefined) {
        const { clientWidth, clientHeight } = entry.target;
        followRoom({ pageWidth: clientWidth, pageHeight: clientHeight, clearance });
      }
    });
    resized.observe(page.current);
    const stopClearance = clearanceBelow?.subscribe(() => {
      followRoom({ pageWidth, pageHeight, clearance: clearanceBelow.getSnapshot() });
    });
    // The browser places the caret just after the focus.
    const caretPlaced = setTimeout(() => {
      if (isKeyboardOpen() || !caretShows(pageHeight - clearance)) {
        scrollTargetIntoView();
      }
    }, 0);
    stopFollowing = () => {
      resized.disconnect();
      stopClearance?.();
      clearTimeout(caretPlaced);
    };
  }

  function onBlur(): void {
    stopFollowing?.();
    stopFollowing = null;
  }

  // A writer who has scrolled up to reread is left there: they did not change the room. Turning the phone
  // wraps the whole story anew, so where the caret was before says nothing, and they are taken to it.
  function followRoom(next: { pageWidth: number; pageHeight: number; clearance: number }): void {
    // A field that unmounts with the focus gets no blur event.
    if (target.current === null) {
      onBlur();
      return;
    }

    const turned = next.pageWidth !== pageWidth;
    const previousRoom = pageHeight - clearance;
    pageWidth = next.pageWidth;
    pageHeight = next.pageHeight;
    clearance = next.clearance;
    if (turned || (pageHeight - clearance !== previousRoom && caretShows(previousRoom))) {
      scrollTargetIntoView();
    }
  }

  // The browser also reports a layout when the target only moves, as it does while the writer scrolls
  // up to reread. A slow phone can report the last line's growth after that scroll has begun.
  function onTargetLayout(event: TargetLayout): void {
    const { height } = event.nativeEvent.layout;
    const growth = height - targetHeight;
    targetHeight = height;
    if (growth > 0 && caretShows(pageHeight - clearance + growth)) {
      scrollIfFollowing();
    }
  }

  function scrollIfFollowing(): void {
    if (stopFollowing !== null) {
      scrollTargetIntoView();
    }
  }

  function caretShows(room: number): boolean {
    const field = writtenField();

    return (
      field !== null &&
      page.current instanceof HTMLElement &&
      caretLineShows(visibleIn(page.current, room), field)
    );
  }

  function scrollTargetIntoView(): void {
    const field = writtenField();
    if (
      field !== null &&
      page.current instanceof HTMLElement &&
      target.current instanceof HTMLElement
    ) {
      const visible = visibleIn(page.current, page.current.clientHeight - clearance);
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

function visibleIn(page: HTMLElement, room: number): Extent {
  const { top } = page.getBoundingClientRect();

  return { top, bottom: top + room };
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

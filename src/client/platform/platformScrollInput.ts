import { keyScroll } from "../logic/keyScroll";
import type { PageScroller } from "../services/pageScroller";
import { reduceMotion } from "../services/reduceMotion";

const SCROLL_KEYS = new Set(["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", " "]);
const CONTROL = "a[href], button, [role='button'], [role='checkbox'], [role='switch']";
const FIELD = "input, textarea, select, [contenteditable]";
const PIXELS_PER_LINE = 36;

/**
 * Lets the keys that scroll a page scroll the story before the reader has clicked it. A browser
 * gives them to what has focus, and on a page that has just opened nothing in the story has.
 * Attach it to the page. It listens to the document, where a key goes when nothing has focus.
 */
export function createScrollKeys(scroller: PageScroller): (page: unknown) => void {
  const pressed = (event: KeyboardEvent): void => {
    const story = scroller.element();
    const { target, key } = event;
    if (
      !(story instanceof HTMLElement) ||
      !(target instanceof Element) ||
      !SCROLL_KEYS.has(key) ||
      event.defaultPrevented ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      story.contains(target) ||
      isBehind(story, target) ||
      target.matches(FIELD) ||
      scrollsByItself(target)
    ) {
      return;
    }

    if (!target.matches(CONTROL)) {
      // The browser scrolls whatever has focus once this returns.
      story.focus({ preventScroll: true });
      return;
    }

    // A control keeps its focus, and the keys that press it or move between controls.
    const by = keyScroll(key, scroller.position());
    if (by !== null) {
      event.preventDefault();
      scroller.moveBy(by, !reduceMotion.getSnapshot());
    }
  };

  return (page) => {
    if (page === null) {
      document.removeEventListener("keydown", pressed);
    } else {
      document.addEventListener("keydown", pressed);
    }
  };
}

/** Scrolls the story for a wheel that turns over what lies beside it and does not scroll. */
export function passWheelOn(event: unknown, scroller: PageScroller): void {
  const story = scroller.element();
  if (!(story instanceof HTMLElement) || !isWheel(event) || event.ctrlKey) {
    return;
  }

  const { target, currentTarget, deltaY, deltaMode } = event;
  if (
    deltaY === 0 ||
    // A menu or a dialog is outside the page, but its events still reach here.
    !currentTarget.contains(target) ||
    story.contains(target) ||
    isBehind(story, target) ||
    scrollsByItself(target)
  ) {
    return;
  }

  const unit =
    deltaMode === WheelEvent.DOM_DELTA_PIXEL
      ? 1
      : deltaMode === WheelEvent.DOM_DELTA_LINE
        ? PIXELS_PER_LINE
        : scroller.position().viewportHeight;
  scroller.moveBy(deltaY * unit, false);
}

interface Wheel {
  target: Element;
  currentTarget: Element;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
}

function isWheel(event: unknown): event is Wheel {
  return (
    event instanceof Object &&
    "deltaY" in event &&
    "target" in event &&
    event.target instanceof Element &&
    "currentTarget" in event &&
    event.currentTarget instanceof Element
  );
}

/** The story is under a panel or a dialog, or on a page that is not the one shown. */
function isBehind(story: HTMLElement, target: Element): boolean {
  return (
    story.closest("[inert]") !== null ||
    story.clientHeight === 0 ||
    target.closest("[role='dialog'], [role='alertdialog'], [role='menu']") !== null ||
    document.querySelector("[aria-modal='true']") !== null
  );
}

function scrollsByItself(target: Element): boolean {
  for (
    let at: Element | null = target;
    at !== null && at !== document.body;
    at = at.parentElement
  ) {
    if (
      at.scrollHeight > at.clientHeight &&
      ["auto", "scroll"].includes(getComputedStyle(at).overflowY)
    ) {
      return true;
    }
  }

  return false;
}

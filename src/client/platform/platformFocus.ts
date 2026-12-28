import { flushSync } from "react-dom";

export function focusInPlace(target: unknown): void {
  if (target instanceof HTMLElement) {
    target.focus({ preventScroll: true });
  }
}

/** For a line that takes the place of the page: focus moves to it, so it is read and is the place kept. */
export function focusOrAnnounce(target: unknown, _text: string): void {
  focusInPlace(target);
}

/** A panel that opens, or shows something else, says so from its heading. */
export function focusHeadingIn(container: unknown): void {
  if (container instanceof HTMLElement) {
    const heading = container.querySelector("h2");
    heading?.setAttribute("tabindex", "-1");
    focusInPlace(heading);
  }
}

/** For a panel that comes after it was asked for: not from whoever has since focused something. */
export function focusHeadingInIfLost(container: unknown): void {
  if (document.activeElement === null || document.activeElement === document.body) {
    focusHeadingIn(container);
  }
}

/**
 * For a sheet that shows something else: if the control with focus went with what it showed before,
 * focus moves to the open sheet's heading.
 */
export function focusSheetHeadingIfLost(): void {
  focusIfLost(() => document.querySelector("dialog[open] h2"));
}

export function focusAtEnd(target: unknown): void {
  // React may not have put a suggestion's text in the field yet.
  flushSync(() => undefined);
  focusInPlace(target);
  if (target instanceof HTMLTextAreaElement) {
    target.setSelectionRange(target.value.length, target.value.length);
    // Safari does not say that code has moved the caret.
    target.dispatchEvent(new Event("selectionchange", { bubbles: true }));
  }
}

/** Tamagui's web field ignores React Native's `selectTextOnFocus`. */
export function selectAll(target: unknown): void {
  if (target instanceof HTMLInputElement) {
    target.select();
  }
}

export function showInList(target: unknown): void {
  if (target instanceof HTMLElement) {
    target.scrollIntoView({ block: "nearest" });
  }
}

/** Focuses what `find` gives if the last thing with focus has gone, or can no longer take keys. */
export function focusIfLost(find: () => unknown): void {
  if (document.activeElement === null || document.activeElement === document.body) {
    focusInPlace(find());
  }
}

/** Whether nothing has focus, or the element named `id` has it. */
export function focusIsLostOrOn(id: string): boolean {
  const active = document.activeElement;

  return active === null || active === document.body || active.id === id;
}

/** Whether focus, as it leaves an element, stays in one of `places`. */
export function focusStaysIn(event: unknown, places: readonly unknown[]): boolean {
  const goesTo =
    event instanceof Object && "relatedTarget" in event && event.relatedTarget !== null
      ? event.relatedTarget
      : // Another window or tab took it: the page still has its place.
        document.activeElement;

  return (
    goesTo instanceof Node &&
    places.some((place) => place instanceof HTMLElement && place.contains(goesTo))
  );
}

/** What has focus now, to give it back to once what it opens has gone. */
export function focused(): unknown {
  return document.activeElement;
}

export function focusByIdIfLost(id: string): void {
  focusIfLost(() => document.getElementById(id));
}

export function focusById(id: string): void {
  focusInPlace(document.getElementById(id));
}

import type { RefObject } from "react";
import { useContext, useState } from "react";
import { Keyboard } from "react-native";

import type { Store } from "../../client/services/store";
import { PageScrollContext } from "./PageScrollContext";

/** Handlers for the field: `onFocus` and `onBlur`. */
interface KeyboardClearance {
  onFocus: () => void;
  onBlur: () => void;
}

interface KeyboardScroller {
  measureInWindow: (callback: (x: number, y: number) => void) => void;
  scrollResponderScrollNativeHandleToKeyboard: (
    node: unknown,
    additionalOffset: number,
    preventNegativeScrollOffset: boolean,
  ) => void;
}

/**
 * Returns handlers for a field's `onFocus` and `onBlur`. Once the keyboard is up, focus scrolls
 * the page so the whole `target` (the field and the buttons under it) ends above the keyboard.
 * The page's own `automaticallyAdjustKeyboardInsets` only brings the field itself into view, so a
 * button below the field would stay behind the keyboard.
 *
 * `clearanceBelow` holds the height of what floats above the keyboard under the target, such as
 * `AddBar`. The target ends that far above the keyboard, so the floating bar never covers it, and
 * moves up again when that grows while the writer types.
 */
export function useKeepAboveKeyboard(
  target: RefObject<unknown>,
  clearanceBelow?: Store<number>,
): KeyboardClearance {
  const page = useContext(PageScrollContext);
  const [clearance] = useState(() => keepAboveKeyboard(page, target, clearanceBelow));

  return clearance;
}

function keepAboveKeyboard(
  page: RefObject<unknown>,
  target: RefObject<unknown>,
  clearanceBelow: Store<number> | undefined,
): KeyboardClearance {
  let stopFollowing: (() => void) | null = null;

  function onFocus(): void {
    onBlur();

    const stopClearance = clearanceBelow?.subscribe(() => {
      if (Keyboard.isVisible()) {
        scrollTargetIntoView();
      }
    });
    if (Keyboard.isVisible()) {
      stopFollowing = () => stopClearance?.();
      scrollTargetIntoView();
      return;
    }

    const opening = Keyboard.addListener("keyboardDidShow", () => {
      opening.remove();
      scrollTargetIntoView();
    });
    stopFollowing = () => {
      opening.remove();
      stopClearance?.();
    };
  }

  function onBlur(): void {
    stopFollowing?.();
    stopFollowing = null;
  }

  function scrollTargetIntoView(): void {
    // A field that unmounts with the focus gets no blur event.
    if (target.current === null) {
      onBlur();
      return;
    }

    scrollAboveKeyboard(page.current, target.current, clearanceBelow?.getSnapshot() ?? 0);
  }

  return { onFocus, onBlur };
}

function scrollAboveKeyboard(scroller: unknown, node: unknown, clearance: number): void {
  if (isKeyboardScroller(scroller)) {
    // React Native measures the target from the top of the scrolled content but compares it
    // with the keyboard's position on screen, so it stops short by the height of what sits
    // above the page: the status bar and the native header. That distance is passed in as the extra offset.
    scroller.measureInWindow((_x, pageTop) => {
      scroller.scrollResponderScrollNativeHandleToKeyboard(node, pageTop + clearance, true);
    });
  }
}

function isKeyboardScroller(value: unknown): value is KeyboardScroller {
  return (
    typeof value === "object" &&
    value !== null &&
    "measureInWindow" in value &&
    typeof value.measureInWindow === "function" &&
    "scrollResponderScrollNativeHandleToKeyboard" in value &&
    typeof value.scrollResponderScrollNativeHandleToKeyboard === "function"
  );
}

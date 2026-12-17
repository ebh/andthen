import type { RefObject } from "react";
import { useContext, useEffect, useRef } from "react";
import type { EventSubscription } from "react-native";
import { Keyboard } from "react-native";

import { PageScrollContext } from "./PageScrollContext";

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
 * `clearanceBelow` is the height of what floats above the keyboard under the target, such as
 * `AddBar`. The target ends that far above the keyboard, so the floating bar never covers it.
 */
export function useKeepAboveKeyboard(
  target: RefObject<unknown>,
  clearanceBelow = 0,
): {
  onFocus: () => void;
  onBlur: () => void;
} {
  const page = useContext(PageScrollContext);
  const waiting = useRef<EventSubscription | null>(null);
  // Read when the scroll runs: the bar may be measured only after focus, once the page has scrolled to the field.
  const clearance = useRef(clearanceBelow);
  const focused = useRef(false);

  const stopWaiting = (): void => {
    waiting.current?.remove();
    waiting.current = null;
  };

  // A field that loses focus before the keyboard opens, or unmounts, must not scroll the page for
  // the next field that opens it.
  useEffect(() => {
    const subscription = waiting;
    return () => {
      subscription.current?.remove();
    };
  }, []);

  const scrollTargetIntoView = (): void => {
    scrollAboveKeyboard(page.current, target.current, clearance.current);
  };

  // What floats above the keyboard can grow while the writer types, such as a line added to the
  // bar. The target must stay above it, or the last lines of the text end up under it.
  useEffect(() => {
    clearance.current = clearanceBelow;
    if (focused.current && Keyboard.isVisible()) {
      scrollAboveKeyboard(page.current, target.current, clearanceBelow);
    }
  }, [clearanceBelow, page, target]);

  const onFocus = (): void => {
    focused.current = true;
    stopWaiting();

    if (Keyboard.isVisible()) {
      scrollTargetIntoView();
      return;
    }

    waiting.current = Keyboard.addListener("keyboardDidShow", () => {
      stopWaiting();
      scrollTargetIntoView();
    });
  };

  const onBlur = (): void => {
    focused.current = false;
    stopWaiting();
  };

  return { onFocus, onBlur };
}

function scrollAboveKeyboard(scroller: unknown, node: unknown, clearance: number): void {
  if (isKeyboardScroller(scroller) && node !== null) {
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

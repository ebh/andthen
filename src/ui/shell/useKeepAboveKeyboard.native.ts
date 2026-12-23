import { HeaderHeightContext } from "expo-router/react-navigation";
import type { RefObject } from "react";
import { useContext, useState } from "react";
import { Keyboard, TextInput, useWindowDimensions, type KeyboardMetrics } from "react-native";
import { useMedia } from "tamagui";

import { caretInNewText } from "../../client/logic/caretInNewText";
import { passageType, type PassageType } from "../../client/logic/passageFieldHeight";
import { caretLineShows, scrollPastField, type Extent } from "../../client/logic/scrollPastField";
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

/** What the page says about itself as it renders. */
interface Surroundings extends PassageType {
  headerBottom: number;
}

interface KeyboardFollower {
  onFocus: (surroundings: Surroundings) => void;
  onBlur: () => void;
  onType: (text: string, surroundings: Surroundings) => void;
  onCaretMove: (caret: number) => void;
  onTargetLayout: (event: TargetLayout, text: string, surroundings: Surroundings) => void;
}

interface Measurable {
  measureInWindow: (
    callback: (x: number, y: number, width: number, height: number) => void,
  ) => void;
}

interface Frame extends Extent {
  width: number;
}

interface Written extends Surroundings {
  text: string;
  caret: number;
}

interface KeyboardScroller extends Measurable {
  scrollResponderScrollNativeHandleToKeyboard: (
    node: unknown,
    additionalOffset: number,
    preventNegativeScrollOffset: boolean,
  ) => void;
}

// iOS animates a scroll for about 0.3 seconds, and until it ends a view measures as where it is on the way.
const SCROLL_ANIMATION_MS = 400;

/**
 * The page's own `automaticallyAdjustKeyboardInsets` only brings the field into view as the keyboard
 * opens, so a button under the field, or the line being typed, would end up behind the keyboard.
 * `clearanceBelow` holds the height of what floats above the keyboard under the target.
 */
export function useKeepAboveKeyboard(
  target: RefObject<unknown>,
  clearanceBelow?: Store<number>,
): KeyboardClearance {
  const page = useContext(PageScrollContext);
  const headerBottom = useContext(HeaderHeightContext) ?? 0;
  const { md: isWide } = useMedia();
  const { fontScale } = useWindowDimensions();
  const [follower] = useState(() => keepAboveKeyboard(page, target, clearanceBelow));

  const { fontSize, lineHeight } = passageType(isWide);
  const surroundings = {
    headerBottom,
    fontSize: fontSize * fontScale,
    lineHeight: lineHeight * fontScale,
  };

  return {
    ...follower,
    onFocus: () => {
      follower.onFocus(surroundings);
    },
    onType: (text) => {
      follower.onType(text, surroundings);
    },
    onTargetLayout: (event, text) => {
      follower.onTargetLayout(event, text, surroundings);
    },
  };
}

function keepAboveKeyboard(
  page: RefObject<unknown>,
  target: RefObject<unknown>,
  clearanceBelow: Store<number> | undefined,
): KeyboardFollower {
  let stopFollowing: (() => void) | null = null;
  let caretReported: ReturnType<typeof setTimeout> | undefined;
  let takenToCaretAt = Number.NEGATIVE_INFINITY;
  let keyboardFrame: KeyboardMetrics | null = null;
  let clearance = 0;
  let targetHeight = 0;
  let written: Written = {
    text: "",
    caret: Number.POSITIVE_INFINITY,
    headerBottom: 0,
    fontSize: 0,
    lineHeight: 0,
  };

  function onFocus(surroundings: Surroundings): void {
    onBlur();

    written = { ...written, ...surroundings };
    keyboardFrame = openKeyboard();
    clearance = clearanceBelow?.getSnapshot() ?? 0;
    const stopClearance = clearanceBelow?.subscribe(() => {
      const previous = clearance;
      clearance = clearanceBelow.getSnapshot();
      const keyboard = openKeyboard();
      if (keyboard !== null) {
        scrollTargetIntoView(keyboard.screenY - previous);
      }
    });
    const shown = Keyboard.addListener("keyboardDidShow", ({ endCoordinates }) => {
      if (endCoordinates.height > 0) {
        const previous = keyboardFrame;
        keyboardFrame = endCoordinates;
        followKeyboard(endCoordinates, previous);
      }
    });
    // The field keeps its focus while a sheet hides the keyboard, and the same keyboard then returns.
    const hidden = Keyboard.addListener("keyboardDidHide", () => {
      keyboardFrame = keyboardFrame === null ? null : belowScreen(keyboardFrame);
    });
    stopFollowing = () => {
      shown.remove();
      hidden.remove();
      stopClearance?.();
    };
    if (keyboardFrame !== null) {
      scrollOnceCaretIsReported();
    }
  }

  // iOS reports the caret just after the focus or the text that moved it.
  function scrollOnceCaretIsReported(): void {
    clearTimeout(caretReported);
    caretReported = setTimeout(scrollTargetIntoView, 0);
  }

  function onBlur(): void {
    clearTimeout(caretReported);
    stopFollowing?.();
    stopFollowing = null;
  }

  function onType(text: string, surroundings: Surroundings): void {
    written = { ...written, ...surroundings, text };
    if (stopFollowing !== null) {
      scrollOnceCaretIsReported();
    }
  }

  function onCaretMove(caret: number): void {
    written = { ...written, caret };
  }

  function onTargetLayout(event: TargetLayout, text: string, surroundings: Surroundings): void {
    const { height } = event.nativeEvent.layout;
    const growth = Math.max(0, height - targetHeight);
    // Typing has reported its text already.
    const wasSetByCode = text !== written.text;
    const caret = wasSetByCode
      ? caretInNewText({ draft: written.text, caret: written.caret }, text)
      : written.caret;
    targetHeight = height;
    written = { ...surroundings, text, caret };
    if (stopFollowing === null) {
      return;
    }

    // A suggestion or an Undo is a change the writer asked to see. A draft that empties is one that was
    // sent, and an error line grows the target too, both perhaps long after the writer looked away.
    if (wasSetByCode && text !== "") {
      scrollTargetIntoView();
    } else if (growth > 0 || wasSetByCode) {
      followGrowth(growth);
    }
  }

  function followGrowth(growth: number): void {
    const keyboard = openKeyboard();
    if (keyboard === null) {
      return;
    }

    const onTheWayToCaret = Date.now() - takenToCaretAt < SCROLL_ANIMATION_MS;
    scrollTargetIntoView(onTheWayToCaret ? undefined : keyboard.screenY - clearance + growth);
  }

  // As the keyboard changes height, React Native moves the page until the caret is just above it, which
  // is behind what floats there. So a caret anywhere above the keyboard is one the writer is taken to.
  function followKeyboard(keyboard: KeyboardMetrics, previous: KeyboardMetrics | null): void {
    if (previous === null || previous.width !== keyboard.width) {
      scrollTargetIntoView();
    } else {
      scrollTargetIntoView(Math.max(previous.screenY, keyboard.screenY));
    }
  }

  // A writer who has scrolled up to reread is left there by a change they did not make. Pass where the
  // visible part ended before that change.
  function scrollTargetIntoView(caretShownAbove?: number): void {
    // A field that unmounts with the focus gets no blur event.
    if (target.current === null) {
      onBlur();
      return;
    }

    const field = TextInput.State.currentlyFocusedInput();
    const keyboard = openKeyboard();
    if (
      keyboard !== null &&
      isMeasurable(field) &&
      isMeasurable(target.current) &&
      isKeyboardScroller(page.current)
    ) {
      if (caretShownAbove === undefined) {
        takenToCaretAt = Date.now();
      }
      scrollAboveKeyboard(page.current, target.current, field, {
        ...written,
        keyboardTop: keyboard.screenY,
        clearance,
        caretShownAbove,
      });
    }
  }

  return { onFocus, onBlur, onType, onCaretMove, onTargetLayout };
}

// The keyboard also "shows" with no size as the app goes to the background.
function openKeyboard(): KeyboardMetrics | null {
  const keyboard = Keyboard.metrics() ?? null;

  return keyboard !== null && keyboard.height > 0 ? keyboard : null;
}

function belowScreen(keyboard: KeyboardMetrics): KeyboardMetrics {
  return { ...keyboard, screenY: keyboard.screenY + keyboard.height, height: 0 };
}

function scrollAboveKeyboard(
  scroller: KeyboardScroller,
  target: Measurable,
  field: Measurable,
  {
    keyboardTop,
    clearance,
    headerBottom,
    caretShownAbove,
    ...written
  }: Written & {
    keyboardTop: number;
    clearance: number;
    /** Leave a page alone whose caret did not show above this. */
    caretShownAbove: number | undefined;
  },
): void {
  measure(scroller, (page) => {
    measure(target, (targetFrame) => {
      measure(field, (fieldFrame) => {
        const writtenField = { ...fieldFrame, ...written };
        // The page runs under a see-through header.
        const top = Math.max(page.top, headerBottom);
        if (
          caretShownAbove !== undefined &&
          !caretLineShows({ top, bottom: caretShownAbove }, writtenField)
        ) {
          return;
        }

        const visible = { top, bottom: keyboardTop - clearance };
        const distance = scrollPastField(visible, targetFrame, writtenField);
        if (distance > 0) {
          // React Native puts the target's end at the keyboard's top edge, plus this offset. It
          // measures the target from the top of the scrolled content but the keyboard from the top
          // of the screen, so the offset also makes up for what sits above the page.
          scroller.scrollResponderScrollNativeHandleToKeyboard(
            target,
            page.top + distance - (targetFrame.bottom - keyboardTop),
            true,
          );
        }
      });
    });
  });
}

function measure(view: Measurable, use: (frame: Frame) => void): void {
  view.measureInWindow((_x, top, width, height) => {
    use({ top, bottom: top + height, width });
  });
}

function isKeyboardScroller(value: unknown): value is KeyboardScroller {
  return (
    isMeasurable(value) &&
    "scrollResponderScrollNativeHandleToKeyboard" in value &&
    typeof value.scrollResponderScrollNativeHandleToKeyboard === "function"
  );
}

function isMeasurable(value: unknown): value is Measurable {
  return (
    typeof value === "object" &&
    value !== null &&
    "measureInWindow" in value &&
    typeof value.measureInWindow === "function"
  );
}

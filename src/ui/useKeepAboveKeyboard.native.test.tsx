// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PageScrollContext } from "./PageScrollContext";
import { useKeepAboveKeyboard } from "./useKeepAboveKeyboard.native";

const keyboard = vi.hoisted(() => ({
  visible: false,
  listeners: new Map<string, () => void>(),
  removed: vi.fn<() => void>(),
}));

vi.mock("react-native", () => ({
  Keyboard: {
    isVisible: () => keyboard.visible,
    addListener: (event: string, listener: () => void) => {
      keyboard.listeners.set(event, listener);
      return { remove: keyboard.removed };
    },
  },
}));

const PAGE_TOP = 59;

function setUp(page: unknown) {
  const scrollToKeyboard = vi.fn<(node: unknown, offset: number, prevent: boolean) => void>();
  const target = { current: { name: "form" } };
  const pageRef = {
    current:
      page === "scroller"
        ? {
            measureInWindow: (callback: (x: number, y: number) => void) => {
              callback(0, PAGE_TOP);
            },
            scrollResponderScrollNativeHandleToKeyboard: scrollToKeyboard,
          }
        : page,
  };
  const wrapper = ({ children }: { children: ReactNode }) => (
    <PageScrollContext value={pageRef}>{children}</PageScrollContext>
  );
  const { result, unmount } = renderHook(() => useKeepAboveKeyboard(target), { wrapper });

  return { ...result.current, scrollToKeyboard, target, unmount };
}

describe("useKeepAboveKeyboard on a phone", () => {
  beforeEach(() => {
    keyboard.visible = false;
    keyboard.listeners.clear();
    keyboard.removed.mockClear();
  });

  // Pins that the whole form, not just the focused field, is scrolled above the keyboard, and that
  // the page's own distance from the top of the screen is added, which React Native leaves out.
  // Without it the submit button stays behind the keyboard.
  it("scrolls the form above a keyboard that is already up", () => {
    keyboard.visible = true;
    const { onFocus, scrollToKeyboard, target } = setUp("scroller");

    onFocus();

    expect(scrollToKeyboard).toHaveBeenCalledExactlyOnceWith(target.current, PAGE_TOP, true);
  });

  // Pins that the scroll waits for the keyboard to finish opening, since the keyboard's height is
  // only known then, and that it runs once.
  it("scrolls once the keyboard has opened", () => {
    const { onFocus, scrollToKeyboard } = setUp("scroller");

    onFocus();
    expect(scrollToKeyboard).not.toHaveBeenCalled();

    keyboard.listeners.get("keyboardDidShow")?.();

    expect(scrollToKeyboard).toHaveBeenCalledTimes(1);
    expect(keyboard.removed).toHaveBeenCalledTimes(1);
  });

  // Pins that a field which loses focus before the keyboard opens stops waiting, so the next field
  // to open the keyboard, such as the name field, does not scroll the page to this form.
  it("stops waiting when the field loses focus", () => {
    const { onFocus, onBlur } = setUp("scroller");

    onFocus();
    onBlur();

    expect(keyboard.removed).toHaveBeenCalledTimes(1);
  });

  // Pins that a form that unmounts while waiting leaves no listener behind.
  it("stops waiting when the form unmounts", () => {
    const { onFocus, unmount } = setUp("scroller");

    onFocus();
    unmount();

    expect(keyboard.removed).toHaveBeenCalledTimes(1);
  });

  // Pins that a page without the scroll method, such as a test render, is left alone instead of
  // throwing.
  it("does nothing when the page cannot scroll to the keyboard", () => {
    keyboard.visible = true;
    const { onFocus } = setUp({});

    expect(() => {
      onFocus();
    }).not.toThrow();
  });
});

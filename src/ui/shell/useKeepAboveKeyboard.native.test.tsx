import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createStore } from "../../client/services/store";
import { PageScrollContext } from "./PageScrollContext";
import { useKeepAboveKeyboard } from "./useKeepAboveKeyboard.native";

const keyboard = vi.hoisted(() => ({
  visible: false,
  listeners: new Set<() => void>(),
}));

vi.mock("react-native", () => ({
  Keyboard: {
    isVisible: () => keyboard.visible,
    addListener: (event: string, listener: () => void) => {
      if (event === "keyboardDidShow") {
        keyboard.listeners.add(listener);
      }

      return { remove: () => keyboard.listeners.delete(listener) };
    },
  },
}));

const PAGE_TOP = 59;

function openKeyboard(): void {
  keyboard.visible = true;
  for (const listener of keyboard.listeners) {
    listener();
  }
}

function setUp(page: unknown, clearanceBelow = 0) {
  const scrollToKeyboard = vi.fn<(node: unknown, offset: number, prevent: boolean) => void>();
  const target: { current: { name: string } | null } = { current: { name: "form" } };
  const clearance = createStore(clearanceBelow);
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
  const { result } = renderHook(() => useKeepAboveKeyboard(target, clearance), { wrapper });

  return {
    ...result.current,
    scrollToKeyboard,
    target,
    setClearance: (height: number) => {
      clearance.update(() => height);
    },
  };
}

describe("useKeepAboveKeyboard on a phone", () => {
  beforeEach(() => {
    keyboard.visible = false;
    keyboard.listeners.clear();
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

  // Pins that what floats above the keyboard under the target is kept clear: without it the
  // story page's floating bar covers the passage field the writer is typing in.
  it("leaves room under the target for what floats above the keyboard", () => {
    keyboard.visible = true;
    const { onFocus, scrollToKeyboard, target } = setUp("scroller", 200);

    onFocus();

    expect(scrollToKeyboard).toHaveBeenCalledExactlyOnceWith(target.current, PAGE_TOP + 200, true);
  });

  // Pins that the clearance is read when the scroll runs, not when focus happened: the bar is
  // measured only once it mounts, after the page has scrolled to the field.
  it("uses the clearance as it is when the keyboard has opened", () => {
    const { onFocus, scrollToKeyboard, target, setClearance } = setUp("scroller", 0);

    onFocus();
    setClearance(200);
    openKeyboard();

    expect(scrollToKeyboard).toHaveBeenCalledExactlyOnceWith(target.current, PAGE_TOP + 200, true);
  });

  // Pins that a bar which grows while the writer types, such as the turn-passed line, scrolls the
  // field up again. Without it the last lines of the draft sit under the bar.
  it("scrolls again when what floats above the keyboard grows while the field has focus", () => {
    keyboard.visible = true;
    const { onFocus, scrollToKeyboard, target, setClearance } = setUp("scroller", 200);
    onFocus();
    scrollToKeyboard.mockClear();

    setClearance(240);

    expect(scrollToKeyboard).toHaveBeenCalledExactlyOnceWith(target.current, PAGE_TOP + 240, true);
  });

  // Pins that a field that is not being typed in is left alone when the bar changes size.
  it("does not scroll when the clearance changes without focus", () => {
    keyboard.visible = true;
    const { scrollToKeyboard, setClearance } = setUp("scroller", 200);

    setClearance(240);

    expect(scrollToKeyboard).not.toHaveBeenCalled();
  });

  // Pins that the scroll waits for the keyboard to finish opening, since the keyboard's height is
  // only known then, and that it runs once.
  it("scrolls once the keyboard has opened", () => {
    const { onFocus, scrollToKeyboard } = setUp("scroller");

    onFocus();
    expect(scrollToKeyboard).not.toHaveBeenCalled();

    openKeyboard();

    expect(scrollToKeyboard).toHaveBeenCalledTimes(1);
    expect(keyboard.listeners.size).toBe(0);
  });

  // Pins that a field which loses focus before the keyboard opens stops waiting, so the next field
  // to open the keyboard, such as the name field, does not scroll the page to this form.
  it("stops waiting when the field loses focus", () => {
    const { onFocus, onBlur } = setUp("scroller");

    onFocus();
    onBlur();

    expect(keyboard.listeners.size).toBe(0);
  });

  // Pins that the bar growing after the writer has left the field scrolls nothing.
  it("does not scroll for the clearance once the field has lost focus", () => {
    keyboard.visible = true;
    const { onFocus, onBlur, scrollToKeyboard, setClearance } = setUp("scroller", 200);
    onFocus();
    onBlur();
    scrollToKeyboard.mockClear();

    setClearance(240);

    expect(scrollToKeyboard).not.toHaveBeenCalled();
  });

  // Pins that a bar which appears before the keyboard has opened does not scroll the page twice.
  it("leaves the scroll to the keyboard when the clearance changes before it has opened", () => {
    const { onFocus, scrollToKeyboard, setClearance } = setUp("scroller", 0);
    onFocus();

    setClearance(200);

    expect(scrollToKeyboard).not.toHaveBeenCalled();
  });

  // Pins that a second focus with no blur between does not leave the first one's listener behind.
  it("waits once however often the field takes focus", () => {
    const { onFocus } = setUp("scroller");

    onFocus();
    onFocus();

    expect(keyboard.listeners.size).toBe(1);
  });

  // Pins that a field which unmounts with the focus, and so gets no blur event, scrolls nothing and
  // stops listening: the next field to open the keyboard would otherwise move the page.
  it("scrolls nothing and stops listening once the field has gone", () => {
    const { onFocus, target, scrollToKeyboard, setClearance } = setUp("scroller", 200);
    onFocus();
    target.current = null;

    openKeyboard();
    target.current = { name: "next form" };
    setClearance(240);

    expect(keyboard.listeners.size).toBe(0);
    expect(scrollToKeyboard).not.toHaveBeenCalled();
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

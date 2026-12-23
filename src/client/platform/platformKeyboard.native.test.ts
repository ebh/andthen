import { beforeEach, describe, expect, it, vi } from "vitest";

import { keyboardHeight } from "./platformKeyboard.native";

interface Metrics {
  height: number;
}

const keyboard = vi.hoisted(() => {
  const listeners = new Map<string, Set<(event: { endCoordinates: Metrics }) => void>>();
  const state: { shown: Metrics | undefined } = { shown: undefined };

  return { listeners, state };
});

vi.mock("react-native", () => ({
  Keyboard: {
    metrics: () => keyboard.state.shown,
    addListener: (name: string, listener: (event: { endCoordinates: Metrics }) => void) => {
      const named = keyboard.listeners.get(name) ?? new Set();
      keyboard.listeners.set(name, named.add(listener));

      return { remove: () => named.delete(listener) };
    },
  },
}));

const LETTERS = { height: 336 };
const SHORTCUT_BAR = { height: 69 };

describe("keyboardHeight", () => {
  beforeEach(() => {
    keyboard.state.shown = undefined;
  });

  it("follows the keyboard while a page listens", () => {
    const leave = keyboardHeight.subscribe(() => undefined);

    tell("keyboardWillShow", LETTERS);
    expect(keyboardHeight.getSnapshot()).toBe(336);
    tell("keyboardWillChangeFrame", { height: 380 });
    expect(keyboardHeight.getSnapshot()).toBe(380);
    tell("keyboardWillHide", LETTERS);
    expect(keyboardHeight.getSnapshot()).toBe(0);

    leave();
  });

  it.each([
    { title: "the shortcut bar of a hardware keyboard", reported: SHORTCUT_BAR },
    { title: "a keyboard with no height", reported: { height: 0 } },
  ])("does not count $title", ({ reported }) => {
    const leave = keyboardHeight.subscribe(() => undefined);

    tell("keyboardWillShow", reported);
    expect(keyboardHeight.getSnapshot()).toBe(0);
    tell("keyboardWillShow", LETTERS);
    tell("keyboardWillChangeFrame", reported);
    expect(keyboardHeight.getSnapshot()).toBe(0);
    leave();
  });

  it("is 0 for the next page when the keyboard closed after the last page left", () => {
    const leave = keyboardHeight.subscribe(() => undefined);
    keyboard.state.shown = LETTERS;
    tell("keyboardWillShow", LETTERS);
    leave();
    keyboard.state.shown = undefined;
    tell("keyboardWillHide", LETTERS);

    const leaveNext = keyboardHeight.subscribe(() => undefined);

    expect(keyboardHeight.getSnapshot()).toBe(0);
    leaveNext();
  });

  it("is 0 once the keyboard has closed, for a page that opened while it was closing", () => {
    keyboard.state.shown = LETTERS;
    const leave = keyboardHeight.subscribe(() => undefined);
    expect(keyboardHeight.getSnapshot()).toBe(336);

    tell("keyboardDidHide", LETTERS);

    expect(keyboardHeight.getSnapshot()).toBe(0);
    leave();
  });
});

function tell(name: string, endCoordinates: Metrics): void {
  for (const listener of keyboard.listeners.get(name) ?? []) {
    listener({ endCoordinates });
  }
}

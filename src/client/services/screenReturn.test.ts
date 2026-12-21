import { describe, expect, it, vi } from "vitest";

import { onScreenReturn, type ScreenFocusEvents } from "./screenReturn";

function fakeScreen() {
  const listeners = { focus: new Set<() => void>(), blur: new Set<() => void>() };
  const events: ScreenFocusEvents = {
    addListener: (type, listener) => {
      listeners[type].add(listener);

      return () => {
        listeners[type].delete(listener);
      };
    },
  };
  const emit = (type: "focus" | "blur"): void => {
    for (const listener of listeners[type]) {
      listener();
    }
  };

  return { events, emit, listeners };
}

describe("onScreenReturn", () => {
  // Pins that opening a page is not a return: the router may send the first focus after the page
  // has already started its first load, which would then run twice.
  it("calls the listener on each focus that follows a blur, and never on the first", () => {
    const { events, emit, listeners } = fakeScreen();
    const listener = vi.fn<() => void>();
    const stop = onScreenReturn(events, listener);

    emit("focus");
    expect(listener).not.toHaveBeenCalled();

    emit("blur");
    expect(listener).not.toHaveBeenCalled();
    emit("focus");
    expect(listener).toHaveBeenCalledOnce();
    emit("focus");
    expect(listener).toHaveBeenCalledOnce();

    emit("blur");
    emit("focus");
    expect(listener).toHaveBeenCalledTimes(2);

    stop();
    expect(listeners.focus.size + listeners.blur.size).toBe(0);
  });
});

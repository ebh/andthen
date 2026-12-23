import { describe, expect, it, vi } from "vitest";

import { onScreenReturn, type ScreenFocusEvents } from "./screenReturn";

function fakeScreen(focused = true) {
  const listeners = { focus: new Set<() => void>(), blur: new Set<() => void>() };
  const events: ScreenFocusEvents = {
    isFocused: () => focused,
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

  // Pins that home, which mounts under the story when a link starts the app, reloads its list on the
  // way back. It has had no focus to lose, so no blur says that it was covered.
  it("counts the first focus of a screen that was mounted under another", () => {
    const { events, emit } = fakeScreen(false);
    const listener = vi.fn<() => void>();
    onScreenReturn(events, listener);

    emit("focus");

    expect(listener).toHaveBeenCalledOnce();
  });
});

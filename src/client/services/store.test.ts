import { describe, expect, it, vi } from "vitest";

import { createStore } from "./store";

describe("createStore", () => {
  // Pins the life of what a store runs, such as a socket: one start however many readers there
  // are, a stop with the last of them, and a new start for a reader that comes back.
  it("starts with the first subscriber, stops with the last, and can start again", () => {
    const stop = vi.fn<() => void>();
    const start = vi.fn<() => () => void>(() => stop);
    const store = createStore(0, start);
    const listener = vi.fn<() => void>();
    expect(start).not.toHaveBeenCalled();

    const leaveFirst = store.subscribe(listener);
    const leaveSecond = store.subscribe(listener);
    expect(start).toHaveBeenCalledOnce();

    leaveFirst();
    leaveFirst();
    expect(stop).not.toHaveBeenCalled();
    leaveSecond();
    expect(stop).toHaveBeenCalledOnce();
    leaveSecond();
    expect(stop).toHaveBeenCalledOnce();

    store.subscribe(listener);
    expect(start).toHaveBeenCalledTimes(2);
  });

  it("tells subscribers when the value changes, and not when it stays the same", () => {
    const store = createStore(1);
    const listener = vi.fn<() => void>();
    const leave = store.subscribe(listener);

    store.update((value) => value + 1);
    expect(store.getSnapshot()).toBe(2);
    expect(listener).toHaveBeenCalledOnce();

    store.update((value) => value);
    expect(listener).toHaveBeenCalledOnce();

    leave();
    store.update((value) => value + 1);
    expect(store.getSnapshot()).toBe(3);
    expect(listener).toHaveBeenCalledOnce();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createFade } from "./fade";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("createFade", () => {
  it("holds, then fades away and stops", () => {
    const fade = createFade(false);
    fade.subscribe(() => undefined);

    vi.advanceTimersByTime(800);
    expect(fade.getSnapshot()).toBe(1);
    vi.advanceTimersByTime(820);
    expect(fade.getSnapshot()).toBeCloseTo(0.25, 1);
    vi.advanceTimersByTime(900);
    expect(fade.getSnapshot()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("goes in one step when it must keep still", () => {
    const fade = createFade(true);
    fade.subscribe(() => undefined);

    vi.advanceTimersByTime(2900);
    expect(fade.getSnapshot()).toBe(1);
    vi.advanceTimersByTime(200);
    expect(fade.getSnapshot()).toBe(0);
  });
});

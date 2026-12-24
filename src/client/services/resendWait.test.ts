import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RESEND_WAIT_SECONDS, createResendWait } from "./resendWait";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createResendWait", () => {
  it("starts with the whole wait", () => {
    expect(createResendWait().getSnapshot()).toBe(RESEND_WAIT_SECONDS);
  });

  it("counts down each second while it is followed", () => {
    const wait = createResendWait();
    wait.subscribe(() => undefined);

    vi.advanceTimersByTime(2000);

    expect(wait.getSnapshot()).toBe(RESEND_WAIT_SECONDS - 2);
  });

  // Pins that a part of a second still counts, so the button never opens early.
  it("rounds a part of a second up", () => {
    let now = 0;
    const wait = createResendWait(() => now);
    wait.subscribe(() => undefined);

    now = 1500;
    vi.advanceTimersByTime(1000);

    expect(wait.getSnapshot()).toBe(RESEND_WAIT_SECONDS - 1);
  });

  it("stops at nothing left", () => {
    const wait = createResendWait();
    wait.subscribe(() => undefined);

    vi.advanceTimersByTime((RESEND_WAIT_SECONDS + 5) * 1000);

    expect(wait.getSnapshot()).toBe(0);
  });

  // Pins the clock over the ticks: a phone that slept shows the real time left when it wakes.
  it("reads the clock, not the number of ticks", () => {
    let now = 0;
    const wait = createResendWait(() => now);
    wait.subscribe(() => undefined);

    now = RESEND_WAIT_SECONDS * 1000;
    vi.advanceTimersByTime(1000);

    expect(wait.getSnapshot()).toBe(0);
  });

  it("starts the wait again when asked", () => {
    const wait = createResendWait();
    wait.subscribe(() => undefined);
    vi.advanceTimersByTime(RESEND_WAIT_SECONDS * 1000);

    wait.restart();

    expect(wait.getSnapshot()).toBe(RESEND_WAIT_SECONDS);
  });

  it("stops ticking once nobody follows it", () => {
    const wait = createResendWait();

    wait.subscribe(() => undefined)();

    expect(vi.getTimerCount()).toBe(0);
  });
});

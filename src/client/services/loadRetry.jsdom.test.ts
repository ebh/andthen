import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiFailure } from "../api/api";
import { createLoadRetry } from "./loadRetry";

const OFFLINE: ApiFailure = { type: "network" };

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(1);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("createLoadRetry", () => {
  it("waits longer after each failure in a row, and the shortest time again after a load works", () => {
    const load = vi.fn<() => void>();
    const retry = createLoadRetry(load);

    retry.after(OFFLINE);
    vi.advanceTimersByTime(499);
    expect(load).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(load).toHaveBeenCalledTimes(1);
    retry.after(OFFLINE);
    vi.advanceTimersByTime(999);
    expect(load).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(load).toHaveBeenCalledTimes(2);

    retry.reset();
    retry.after(OFFLINE);
    vi.advanceTimersByTime(500);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("loads once, as soon as the network is back", () => {
    const load = vi.fn<() => void>();
    createLoadRetry(load).after(OFFLINE);

    window.dispatchEvent(new Event("online"));
    window.dispatchEvent(new Event("online"));
    vi.runAllTimers();

    expect(load).toHaveBeenCalledOnce();
  });

  // Pins that a tab left open behind others does not spend the server's daily requests on itself.
  it("waits while the page is hidden, and loads once it is shown", () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    const load = vi.fn<() => void>();
    createLoadRetry(load).after(OFFLINE);

    vi.advanceTimersByTime(24 * 60 * 60 * 1000);
    expect(load).not.toHaveBeenCalled();
    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));

    expect(load).toHaveBeenCalledOnce();
  });

  it("drops the wait when an earlier load works after all", () => {
    const load = vi.fn<() => void>();
    const retry = createLoadRetry(load);
    retry.after(OFFLINE);

    retry.reset();
    vi.runAllTimers();

    expect(load).not.toHaveBeenCalled();
  });

  it("loads nothing once it is cancelled", () => {
    const load = vi.fn<() => void>();
    const retry = createLoadRetry(load);
    retry.after(OFFLINE);

    retry.cancel();
    window.dispatchEvent(new Event("online"));
    vi.runAllTimers();

    expect(load).not.toHaveBeenCalled();
  });

  it.each<[string, ApiFailure, boolean]>([
    ["a server in trouble", { type: "rejected", status: 500, code: "internal_error" }, true],
    ["a proxy's error page", { type: "unreadable", status: 502 }, true],
    ["a refusal", { type: "rejected", status: 401, code: "invalid_session_token" }, false],
    ["an answer it can't read", { type: "unreadable", status: 200 }, false],
    ["an app that is out of date", { type: "client_outdated" }, false],
  ])("knows whether to load again after %s", (_label, failure, loadsAgain) => {
    const load = vi.fn<() => void>();

    createLoadRetry(load).after(failure);
    vi.runAllTimers();

    expect(load).toHaveBeenCalledTimes(loadsAgain ? 1 : 0);
  });
});

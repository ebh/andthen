import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "../api/api";
import { resultWithin } from "./requestLimit";

const DONE: ApiResult<string> = { ok: true, value: "done" };

describe("resultWithin", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives the result that arrives in time, and leaves no timer behind", async () => {
    await expect(resultWithin(1000, Promise.resolve(DONE))).resolves.toEqual(DONE);

    expect(vi.getTimerCount()).toBe(0);
  });

  it("counts a request that is still out at the limit as a network failure", async () => {
    const settled = vi.fn<(result: ApiResult<string>) => void>();
    const limitPassed = vi.fn<() => void>();
    void resultWithin<string>(1000, new Promise(() => undefined), limitPassed).then(settled);

    await vi.advanceTimersByTimeAsync(999);
    expect(settled).not.toHaveBeenCalled();
    expect(limitPassed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(settled).toHaveBeenCalledExactlyOnceWith({ ok: false, failure: { type: "network" } });
    expect(limitPassed).toHaveBeenCalledOnce();
  });
});

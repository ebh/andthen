import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { UNNOTICED_WAIT_MS, useHasWaited } from "./useHasWaited";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it("says so once a wait is long enough to notice, and stops counting when the page goes", () => {
  const { result, unmount } = renderHook(() => useHasWaited());

  act(() => {
    vi.advanceTimersByTime(UNNOTICED_WAIT_MS - 1);
  });
  expect(result.current).toBe(false);

  act(() => {
    vi.advanceTimersByTime(1);
  });
  expect(result.current).toBe(true);

  const { unmount: leaveEarly } = renderHook(() => useHasWaited());
  leaveEarly();
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

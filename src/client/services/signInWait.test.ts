import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { SIGN_IN_STATE_WAIT_MS } from "./sessionToken";

// The give-up lasts for the page's life, so each test loads the modules afresh.
async function fresh() {
  vi.resetModules();
  const { signInWaitRanOut } = await import("./signInWait");
  const { setSessionSource } = await import("./sessionToken");

  return { signInWaitRanOut, setSessionSource };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it("says so once the wait for Clerk has run out", async () => {
  const { signInWaitRanOut } = await fresh();
  const stop = signInWaitRanOut.subscribe(() => undefined);

  await vi.advanceTimersByTimeAsync(SIGN_IN_STATE_WAIT_MS - 1);
  expect(signInWaitRanOut.getSnapshot()).toBe(false);
  await vi.advanceTimersByTimeAsync(1);

  expect(signInWaitRanOut.getSnapshot()).toBe(true);
  stop();
});

it("says nothing when Clerk loads in time", async () => {
  const { signInWaitRanOut, setSessionSource } = await fresh();
  const listener = vi.fn<() => void>();
  const stop = signInWaitRanOut.subscribe(listener);
  await vi.advanceTimersByTimeAsync(SIGN_IN_STATE_WAIT_MS - 1);
  setSessionSource({ isLoaded: true, isSignedIn: false, getToken: () => Promise.resolve(null) });
  await vi.advanceTimersByTimeAsync(SIGN_IN_STATE_WAIT_MS);

  expect(signInWaitRanOut.getSnapshot()).toBe(false);
  expect(listener).not.toHaveBeenCalled();
  stop();
});

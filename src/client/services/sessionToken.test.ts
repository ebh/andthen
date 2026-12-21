import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SIGN_IN_STATE_WAIT_MS, type SessionSource } from "./sessionToken";

function source(overrides: Partial<SessionSource> = {}): SessionSource {
  return {
    isLoaded: true,
    isSignedIn: false,
    getToken: vi.fn<SessionSource["getToken"]>(() => Promise.resolve("token-1")),
    ...overrides,
  };
}

// The module keeps the source and the give-up for the page's life, so each test loads it afresh.
async function freshSessionToken() {
  vi.resetModules();

  return import("./sessionToken");
}

let sessionToken: Awaited<ReturnType<typeof freshSessionToken>>;

beforeEach(async () => {
  vi.useFakeTimers();
  sessionToken = await freshSessionToken();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("getSessionToken", () => {
  it("returns the token of a loaded Clerk", async () => {
    sessionToken.setSessionSource(source());

    expect(await sessionToken.getSessionToken()).toBe("token-1");
  });

  it("asks Clerk on every call and never keeps the answer", async () => {
    const getToken = vi.fn<SessionSource["getToken"]>();
    getToken.mockResolvedValueOnce("first").mockResolvedValueOnce("second");
    sessionToken.setSessionSource(source({ getToken }));

    expect(await sessionToken.getSessionToken()).toBe("first");
    expect(await sessionToken.getSessionToken()).toBe("second");
    expect(getToken).toHaveBeenCalledTimes(2);
  });

  it("passes no options for a normal call and skipCache for a fresh one", async () => {
    const getToken = vi.fn<SessionSource["getToken"]>(() => Promise.resolve("t"));
    sessionToken.setSessionSource(source({ getToken }));

    await sessionToken.getSessionToken();
    await sessionToken.getSessionToken({ fresh: true });

    expect(getToken).toHaveBeenNthCalledWith(1, undefined);
    expect(getToken).toHaveBeenNthCalledWith(2, { skipCache: true });
  });

  it("is anonymous when Clerk has no token", async () => {
    sessionToken.setSessionSource(source({ getToken: () => Promise.resolve(null) }));

    expect(await sessionToken.getSessionToken()).toBeNull();
  });

  it("is anonymous when Clerk fails to give a token", async () => {
    sessionToken.setSessionSource(source({ getToken: () => Promise.reject(new Error("offline")) }));

    expect(await sessionToken.getSessionToken()).toBeNull();
  });

  it("waits for a source that is not registered yet", async () => {
    const pending = sessionToken.getSessionToken();
    await vi.advanceTimersByTimeAsync(SIGN_IN_STATE_WAIT_MS - 1);
    sessionToken.setSessionSource(source());

    expect(await pending).toBe("token-1");
  });

  it("waits for a source that is registered but not loaded", async () => {
    sessionToken.setSessionSource(source({ isLoaded: false }));
    const pending = sessionToken.getSessionToken();
    await vi.advanceTimersByTimeAsync(SIGN_IN_STATE_WAIT_MS - 1);
    sessionToken.setSessionSource(source());

    expect(await pending).toBe("token-1");
  });

  it("carries on anonymously once the wait runs out", async () => {
    const getToken = vi.fn<SessionSource["getToken"]>(() => Promise.resolve("t"));
    sessionToken.setSessionSource(source({ isLoaded: false, getToken }));
    const pending = sessionToken.getSessionToken();

    await vi.advanceTimersByTimeAsync(SIGN_IN_STATE_WAIT_MS - 1);
    const settled = vi.fn<() => void>();
    void pending.finally(settled);
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);

    expect(await pending).toBeNull();
    expect(getToken).not.toHaveBeenCalled();
  });

  it("does not wait again after giving up", async () => {
    const first = sessionToken.getSessionToken();
    await vi.advanceTimersByTimeAsync(SIGN_IN_STATE_WAIT_MS);
    await first;

    expect(await sessionToken.getSessionToken()).toBeNull();
  });

  it("uses Clerk if it finishes loading after the wait ran out", async () => {
    const first = sessionToken.getSessionToken();
    await vi.advanceTimersByTimeAsync(SIGN_IN_STATE_WAIT_MS);
    await first;
    sessionToken.setSessionSource(source());

    expect(await sessionToken.getSessionToken()).toBe("token-1");
  });

  it("answers every call that was waiting when Clerk loaded", async () => {
    const calls = [sessionToken.getSessionToken(), sessionToken.getSessionToken()];
    sessionToken.setSessionSource(source());

    expect(await Promise.all(calls)).toEqual(["token-1", "token-1"]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

// Pins when listeners hear of a sign-in; without it the block list would keep the contents it was
// fetched with as the anonymous user after the account signs in.
describe("onSignedIn", () => {
  it.each([
    { title: "someone signs in", from: { isSignedIn: false }, to: { isSignedIn: true }, heard: 1 },
    { title: "someone signs out", from: { isSignedIn: true }, to: { isSignedIn: false }, heard: 0 },
    {
      title: "a signed-in state is reported again",
      from: { isSignedIn: true },
      to: { isSignedIn: true },
      heard: 0,
    },
    {
      title: "Clerk loads signed in before the wait ran out",
      from: { isLoaded: false },
      to: { isSignedIn: true },
      heard: 0,
    },
  ])("hears $heard when $title", ({ from, to, heard }) => {
    const listener = vi.fn<() => void>();
    sessionToken.setSessionSource(source(from));
    sessionToken.onSignedIn(listener);

    sessionToken.setSessionSource(source(to));

    expect(listener).toHaveBeenCalledTimes(heard);
  });

  it.each([
    { title: "signed in", isSignedIn: true, heard: 1 },
    { title: "signed out", isSignedIn: false, heard: 0 },
  ])(
    "hears $heard when Clerk loads $title after requests went out anonymous",
    async ({ isSignedIn, heard }) => {
      const listener = vi.fn<() => void>();
      sessionToken.onSignedIn(listener);
      const first = sessionToken.getSessionToken();
      await vi.advanceTimersByTimeAsync(SIGN_IN_STATE_WAIT_MS);
      await first;

      sessionToken.setSessionSource(source({ isSignedIn }));

      expect(listener).toHaveBeenCalledTimes(heard);
    },
  );

  it("stops after the listener is removed", () => {
    const listener = vi.fn<() => void>();
    sessionToken.setSessionSource(source({ isSignedIn: false }));
    sessionToken.onSignedIn(listener)();

    sessionToken.setSessionSource(source({ isSignedIn: true }));

    expect(listener).not.toHaveBeenCalled();
  });
});

describe("sessionIsLoaded and onSessionLoaded", () => {
  it("is true at once for a loaded Clerk, and false once the wait runs out", async () => {
    sessionToken.setSessionSource(source());
    expect(await sessionToken.sessionIsLoaded()).toBe(true);

    const slow = await freshSessionToken();
    slow.setSessionSource(source({ isLoaded: false }));
    const loaded = slow.sessionIsLoaded();
    await vi.advanceTimersByTimeAsync(SIGN_IN_STATE_WAIT_MS);
    expect(await loaded).toBe(false);
  });

  it("calls the listener once, when Clerk first loads", () => {
    const listener = vi.fn<() => void>();
    sessionToken.onSessionLoaded(listener);

    sessionToken.setSessionSource(source({ isLoaded: false }));
    expect(listener).not.toHaveBeenCalled();

    sessionToken.setSessionSource(source());
    sessionToken.setSessionSource(source({ isSignedIn: true }));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("stops after the listener is cancelled", () => {
    const listener = vi.fn<() => void>();
    sessionToken.onSessionLoaded(listener)();

    sessionToken.setSessionSource(source());

    expect(listener).not.toHaveBeenCalled();
  });
});

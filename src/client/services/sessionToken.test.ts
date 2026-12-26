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

// Pins when a session counts as a new one: the list of blocks is held from there until the merge, so a
// session that is missed would show a blocked author's text.
describe("currentSession and onSessionChange", () => {
  const signedIn = { isSignedIn: true };
  const signedOut = { isSignedIn: false };
  const loading = { isLoaded: false, isSignedIn: undefined };

  it.each([
    { title: "a page loads signed in", states: [loading, signedIn], heard: 1, session: 1 },
    { title: "someone signs in", states: [signedOut, signedIn], heard: 1, session: 1 },
    {
      title: "someone signs in through a session that loads",
      states: [signedOut, loading, signedIn],
      heard: 1,
      session: 1,
    },
    { title: "someone signs out", states: [signedIn, signedOut], heard: 2, session: null },
    {
      title: "a session ends while Clerk loads",
      states: [signedIn, loading, signedOut],
      heard: 2,
      session: null,
    },
    { title: "Clerk loads again", states: [signedIn, loading], heard: 1, session: 1 },
    {
      title: "a session comes back after Clerk loads again",
      states: [signedIn, loading, signedIn],
      heard: 2,
      session: 2,
    },
    { title: "Clerk repeats itself", states: [signedIn, signedIn], heard: 1, session: 1 },
    { title: "a page loads signed out", states: [loading, signedOut], heard: 0, session: null },
  ])("hears $heard and has session $session when $title", ({ states, heard, session }) => {
    const listener = vi.fn<() => void>();
    sessionToken.onSessionChange(listener);

    for (const state of states) {
      sessionToken.setSessionSource(source(state));
    }

    expect(listener).toHaveBeenCalledTimes(heard);
    expect(sessionToken.currentSession()).toBe(session);
  });

  it("says a session ended when it does, and not when one appears", () => {
    const ended = vi.fn<() => void>();
    const stop = sessionToken.onSessionEnd(ended);

    sessionToken.setSessionSource(source(signedIn));
    expect(ended).not.toHaveBeenCalled();
    sessionToken.setSessionSource(source(signedOut));
    expect(ended).toHaveBeenCalledOnce();
    sessionToken.setSessionSource(source(signedIn));
    expect(ended).toHaveBeenCalledOnce();

    stop();
    sessionToken.setSessionSource(source(signedOut));
    expect(ended).toHaveBeenCalledOnce();
  });

  it("has no session once there is no source", () => {
    sessionToken.setSessionSource(source(signedIn));

    sessionToken.setSessionSource(null);

    expect(sessionToken.currentSession()).toBeNull();
  });

  it("stops after the listener is removed", () => {
    const listener = vi.fn<() => void>();
    sessionToken.onSessionChange(listener)();

    sessionToken.setSessionSource(source(signedIn));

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

describe("gaveUpOnSignInState", () => {
  it("is true only from the end of the wait until Clerk loads", async () => {
    expect(sessionToken.gaveUpOnSignInState()).toBe(false);
    const pending = sessionToken.getSessionToken();
    await vi.advanceTimersByTimeAsync(SIGN_IN_STATE_WAIT_MS);
    await pending;
    expect(sessionToken.gaveUpOnSignInState()).toBe(true);

    sessionToken.setSessionSource(source());

    expect(sessionToken.gaveUpOnSignInState()).toBe(false);
  });
});

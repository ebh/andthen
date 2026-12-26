import { afterEach, describe, expect, it, vi } from "vitest";

import { ANSWER_LIMIT_MS } from "./accountSession";
import { endSession, NoAnswerError, type EndableClerkClient } from "./endSession";

const ACTIVE = { status: "active", getToken: () => Promise.resolve("tok-1") };

/** A Clerk client with one session, which its server ends when asked, until a test says not. */
function setUp() {
  // What the server lists, what this device has heard of that, and what the page shows.
  let onServer: unknown[] = [ACTIVE];
  let known = onServer;
  let session: typeof ACTIVE | null = ACTIVE;
  const setActive = vi.fn<() => Promise<void>>(() => {
    session = null;

    return Promise.resolve();
  });
  const endOnServer = (): void => {
    onServer = [];
  };
  const removeSessions = vi.fn<() => Promise<void>>(() => {
    endOnServer();
    known = onServer;
    session = null;

    return Promise.resolve();
  });
  // Clerk makes a new list for each answer.
  const reload = vi.fn<() => Promise<void>>(() => {
    known = [...onServer];

    return Promise.resolve();
  });
  const clerk: EndableClerkClient = {
    get client() {
      return { sessions: known, signedInSessions: [...known], removeSessions, reload };
    },
    get session() {
      return session;
    },
    setActive,
    addListener: () => () => undefined,
  };

  return {
    clerk,
    endOnServer,
    reload,
    removeSessions,
    setActive,
    beforehand: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    environment: {
      isOffline: vi.fn<() => boolean>(() => false),
      tellOtherTabs: vi.fn<() => void>(),
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("endSession", () => {
  it("runs what comes beforehand, ends the session, then tells the other tabs", async () => {
    const { clerk, environment, beforehand, reload, removeSessions, setActive } = setUp();

    await endSession(clerk, environment, beforehand);

    expect(beforehand).toHaveBeenCalledBefore(removeSessions);
    expect(removeSessions).toHaveBeenCalledBefore(environment.tellOtherTabs);
    expect(environment.tellOtherTabs).toHaveBeenCalledOnce();
    expect(reload).not.toHaveBeenCalled();
    expect(setActive).not.toHaveBeenCalled();
  });

  it("does nothing on a device that knows it is offline", async () => {
    const { clerk, environment, beforehand, removeSessions } = setUp();
    environment.isOffline.mockReturnValue(true);

    await expect(endSession(clerk, environment, beforehand)).rejects.toThrow("no connection");

    expect(beforehand).not.toHaveBeenCalled();
    expect(removeSessions).not.toHaveBeenCalled();
    expect(environment.tellOtherTabs).not.toHaveBeenCalled();
  });

  it("keeps the session when what comes beforehand fails", async () => {
    const { clerk, environment, beforehand, removeSessions } = setUp();
    beforehand.mockRejectedValue(new Error("Still on"));

    await expect(endSession(clerk, environment, beforehand)).rejects.toThrow("Still on");

    expect(removeSessions).not.toHaveBeenCalled();
  });

  // Pins the lost connection that the browser has not noticed: Clerk resolves and changes nothing.
  it.each([
    ["resolves all the same", () => Promise.resolve()],
    ["is rejected", () => Promise.reject(new Error("Network error"))],
  ])("rejects when the session has not ended and the request %s", async (_how, answer) => {
    const { clerk, environment, reload, removeSessions } = setUp();
    removeSessions.mockImplementation(answer);

    const failed = endSession(clerk, environment);
    await expect(failed).rejects.toThrow("still signed in");
    await expect(failed).rejects.not.toBeInstanceOf(NoAnswerError);
    expect(reload).toHaveBeenCalledOnce();
    expect(environment.tellOtherTabs).not.toHaveBeenCalled();
  });

  // Pins that a session nobody could ask about is told apart from one that goes on: it may have ended.
  it.each([
    ["resolves all the same", () => Promise.resolve()],
    ["is rejected", () => Promise.reject(new Error("Network error"))],
  ])("rejects with no answer when each request %s", async (_how, answer) => {
    const { clerk, environment, reload, removeSessions } = setUp();
    removeSessions.mockImplementation(answer);
    reload.mockImplementation(answer);

    await expect(endSession(clerk, environment)).rejects.toBeInstanceOf(NoAnswerError);
    expect(environment.tellOtherTabs).not.toHaveBeenCalled();
  });

  // Pins a lost answer, and a session that had ended elsewhere: whoever is told that they are still
  // signed in leaves their unsent words on the device.
  it("asks again when the request fails, and signs out here if the session has ended", async () => {
    const { clerk, endOnServer, environment, removeSessions } = setUp();
    removeSessions.mockImplementation(() => {
      endOnServer();

      return Promise.reject(new Error("Network error"));
    });

    await endSession(clerk, environment);

    expect(clerk.session).toBeNull();
    expect(environment.tellOtherTabs).toHaveBeenCalledOnce();
  });

  it("asks again when the request is never answered", async () => {
    vi.useFakeTimers();
    const { clerk, endOnServer, environment, removeSessions } = setUp();
    removeSessions.mockImplementation(() => {
      endOnServer();

      return new Promise(() => undefined);
    });

    const ended = endSession(clerk, environment);
    await vi.advanceTimersByTimeAsync(ANSWER_LIMIT_MS);
    await ended;

    expect(clerk.session).toBeNull();
    expect(environment.tellOtherTabs).toHaveBeenCalledOnce();
  });

  it("signs out here when Clerk hears that the session has ended and goes on showing it", async () => {
    const { clerk, endOnServer, environment, reload, removeSessions } = setUp();
    removeSessions.mockImplementation(async () => {
      endOnServer();
      await reload();
    });

    await endSession(clerk, environment);

    expect(clerk.session).toBeNull();
    expect(reload).toHaveBeenCalledOnce();
  });

  it("sends nothing while Clerk has not loaded", async () => {
    const { clerk, beforehand, environment } = setUp();

    await expect(
      endSession({ ...clerk, client: undefined, session: undefined }, environment, beforehand),
    ).rejects.toThrow("not loaded");
    expect(beforehand).not.toHaveBeenCalled();
  });
});

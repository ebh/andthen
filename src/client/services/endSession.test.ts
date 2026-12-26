import { describe, expect, it, vi } from "vitest";

import { endSession, type EndableClerkClient } from "./endSession";

/** A Clerk client with one session, which its server ends until a test says not. */
function setUp() {
  let signedInSessions = ["session"];
  const removeSessions = vi.fn<() => Promise<void>>(() => {
    signedInSessions = [];

    return Promise.resolve();
  });
  const clerk: EndableClerkClient = {
    get client() {
      return { signedInSessions, removeSessions };
    },
  };

  return {
    clerk,
    removeSessions,
    beforehand: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    environment: {
      isOffline: vi.fn<() => boolean>(() => false),
      tellOtherTabs: vi.fn<() => void>(),
    },
  };
}

describe("endSession", () => {
  it("runs what comes beforehand, ends the session, then tells the other tabs", async () => {
    const { clerk, environment, beforehand, removeSessions } = setUp();

    await endSession(clerk, environment, beforehand);

    expect(beforehand).toHaveBeenCalledBefore(removeSessions);
    expect(removeSessions).toHaveBeenCalledBefore(environment.tellOtherTabs);
    expect(environment.tellOtherTabs).toHaveBeenCalledOnce();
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
  it("rejects when the server did not end the session", async () => {
    const { clerk, environment, removeSessions } = setUp();
    removeSessions.mockResolvedValue(undefined);

    await expect(endSession(clerk, environment)).rejects.toThrow("did not end the session");

    expect(environment.tellOtherTabs).not.toHaveBeenCalled();
  });

  it("rejects when the request fails", async () => {
    const { clerk, environment, removeSessions } = setUp();
    removeSessions.mockRejectedValue(new Error("Network error"));

    await expect(endSession(clerk, environment)).rejects.toThrow("Network error");

    expect(environment.tellOtherTabs).not.toHaveBeenCalled();
  });

  it("rejects while Clerk has not loaded", async () => {
    const { environment } = setUp();

    await expect(endSession({ client: undefined }, environment)).rejects.toThrow("did not end");
  });
});

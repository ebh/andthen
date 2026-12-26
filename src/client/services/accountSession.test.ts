import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createAccountSession,
  sessionStateOf,
  type ClerkClient,
  type ClerkSession,
} from "./accountSession";
import { getSessionToken, setSessionSource } from "./sessionToken";

const LOADING = { isLoaded: false, isSignedIn: undefined };
const SIGNED_OUT = { isLoaded: true, isSignedIn: false };
const SIGNED_IN = { isLoaded: true, isSignedIn: true };

function setUp() {
  let session: ClerkSession | null | undefined;
  let tell: Parameters<ClerkClient["addListener"]>[0] | null = null;
  const removeListener = vi.fn<() => void>();
  let tellOfSignOut: (() => void) | null = null;
  const stopHearingTabs = vi.fn<() => void>();
  const reload = vi.fn<() => Promise<void>>(() => Promise.resolve());
  const clerk: ClerkClient = {
    get session() {
      return session;
    },
    client: { reload },
    addListener: (listener) => {
      tell = listener;

      return removeListener;
    },
  };
  const environment = {
    addDeviceUser: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    refreshTurnAlerts: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    onSignOutInTab: (listener: () => void) => {
      tellOfSignOut = listener;

      return stopHearingTabs;
    },
  };
  const accountSession = createAccountSession(clerk, environment);

  return {
    accountSession,
    environment,
    removeListener,
    stopHearingTabs,
    reload,
    signOutInTab: () => tellOfSignOut?.(),
    clerkSays: (next: ClerkSession | null | undefined) => {
      session = next;
      tell?.({ session: next });
    },
  };
}

function activeSession(token = "tok-1") {
  return {
    status: "active",
    getToken: vi.fn<ClerkSession["getToken"]>(() => Promise.resolve(token)),
  };
}

beforeEach(() => {
  setSessionSource(null);
});

describe("sessionStateOf", () => {
  it.each([
    ["loading", undefined, LOADING],
    ["signed out", null, SIGNED_OUT],
    ["signed in", activeSession(), SIGNED_IN],
    ["signed out while a step is left", { ...activeSession(), status: "pending" }, SIGNED_OUT],
  ])("reads %s", (_name, session, state) => {
    expect(sessionStateOf(session)).toEqual(state);
  });
});

describe("createAccountSession", () => {
  it("is loading until Clerk says something", () => {
    const { accountSession } = setUp();
    accountSession.subscribe(() => undefined);

    expect(accountSession.getSnapshot()).toEqual(LOADING);
  });

  it("follows Clerk and tells its subscribers", () => {
    const { accountSession, clerkSays } = setUp();
    const listener = vi.fn<() => void>();
    accountSession.subscribe(listener);

    clerkSays(activeSession());

    expect(accountSession.getSnapshot()).toEqual(SIGNED_IN);
    expect(listener).toHaveBeenCalledOnce();
  });

  // Pins that a refreshed Clerk session that changes nothing re-renders nothing.
  it("stays silent when Clerk repeats itself", () => {
    const { accountSession, environment, clerkSays } = setUp();
    const listener = vi.fn<() => void>();
    accountSession.subscribe(listener);

    clerkSays(activeSession());
    clerkSays(activeSession("tok-2"));

    expect(listener).toHaveBeenCalledOnce();
    expect(environment.addDeviceUser).toHaveBeenCalledOnce();
  });

  // Pins when the merge runs: without it a signed-out visitor would trigger a merge call.
  it.each([
    ["while Clerk loads", undefined, 0],
    ["when nobody is signed in", null, 0],
    ["when someone is", activeSession(), 1],
  ])("adds the device's stories %s: %#", (_name, session, calls) => {
    const { accountSession, environment, clerkSays } = setUp();
    accountSession.subscribe(() => undefined);

    clerkSays(session);

    expect(environment.addDeviceUser).toHaveBeenCalledTimes(calls);
  });

  it("adds the device's stories again after a sign-out and a new sign-in", () => {
    const { accountSession, environment, clerkSays } = setUp();
    accountSession.subscribe(() => undefined);

    clerkSays(activeSession());
    clerkSays(null);
    clerkSays(activeSession());

    expect(environment.addDeviceUser).toHaveBeenCalledTimes(2);
  });

  // Pins the order: a merge sent before the API client has the session would go out unsigned.
  it("gives the API client the session before it adds the device's stories", async () => {
    const { accountSession, environment, clerkSays } = setUp();
    const token = Promise.withResolvers<string | null>();
    environment.addDeviceUser.mockImplementation(async () => {
      token.resolve(await getSessionToken());
    });
    accountSession.subscribe(() => undefined);

    clerkSays(activeSession());

    expect(await token.promise).toBe("tok-1");
  });

  // Pins the hand-off to the API client: a request made while Clerk loads waits for it, and a
  // fresh token is asked of Clerk as such, or a retry after a 401 would reuse the stale one.
  it("lets a request wait for Clerk, and fetches a fresh token when asked", async () => {
    const { accountSession, clerkSays } = setUp();
    accountSession.subscribe(() => undefined);
    const session = activeSession();
    const pending = getSessionToken();

    clerkSays(session);

    expect(await pending).toBe("tok-1");

    await getSessionToken({ fresh: true });

    expect(session.getToken).toHaveBeenLastCalledWith({ skipCache: true });
  });

  it("refreshes turn alerts once, when it starts", () => {
    const { accountSession, environment, clerkSays } = setUp();

    expect(environment.refreshTurnAlerts).not.toHaveBeenCalled();

    accountSession.subscribe(() => undefined);
    clerkSays(activeSession());

    expect(environment.refreshTurnAlerts).toHaveBeenCalledOnce();
  });

  it("stops listening to Clerk when the last subscriber leaves", () => {
    const { accountSession, removeListener } = setUp();

    accountSession.subscribe(() => undefined)();

    expect(removeListener).toHaveBeenCalledOnce();
  });

  // Pins that a tab left open beside the one that signed out does not go on showing the account.
  it("has Clerk look again when a tab signs out, unless nobody is signed in here", () => {
    const { accountSession, clerkSays, reload, signOutInTab } = setUp();
    accountSession.subscribe(() => undefined);
    reload.mockRejectedValue(new Error("offline"));

    clerkSays(activeSession());
    signOutInTab();
    expect(reload).toHaveBeenCalledOnce();

    clerkSays(null);
    signOutInTab();
    expect(reload).toHaveBeenCalledOnce();
  });
});

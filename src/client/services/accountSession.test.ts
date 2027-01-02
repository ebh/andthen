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
  // What the server lists, and what Clerk has heard of that.
  let onServer: unknown[] = ["session"];
  let signedInSessions = onServer;
  const reload = vi.fn<() => Promise<void>>(() => {
    signedInSessions = onServer;

    return Promise.resolve();
  });
  const setActive = vi.fn<() => Promise<void>>(() => {
    say(null);

    return Promise.resolve();
  });
  const say = (next: ClerkSession | null | undefined): void => {
    session = next;
    tell?.({ session: next });
  };
  const clerk: ClerkClient = {
    get session() {
      return session;
    },
    get client() {
      return { sessions: signedInSessions, signedInSessions, reload };
    },
    setActive,
    addListener: (listener) => {
      tell = listener;

      return removeListener;
    },
  };
  let tellOfAdded: (() => void) | undefined;
  const stopHearingAdded = vi.fn<() => void>();
  const environment = {
    addDeviceUser: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    onDeviceUserAdded: (listener: () => void) => {
      tellOfAdded = listener;

      return stopHearingAdded;
    },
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
    stopHearingAdded,
    deviceUserAdded: () => tellOfAdded?.(),
    reload,
    signOutInTab: () => tellOfSignOut?.(),
    setActive,
    endOnServer: () => {
      onServer = [];
    },
    clerkSays: say,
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

  // The Worker can forget this device's push address as it adds the stories, and nothing would say so.
  it("saves the push registration again each time the device's stories are added", () => {
    const { accountSession, environment, deviceUserAdded, stopHearingAdded } = setUp();
    const stop = accountSession.subscribe(() => undefined);
    expect(environment.refreshTurnAlerts).toHaveBeenCalledOnce();

    deviceUserAdded();

    expect(environment.refreshTurnAlerts).toHaveBeenCalledTimes(2);
    stop();
    expect(stopHearingAdded).toHaveBeenCalledOnce();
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

  it("stops listening to Clerk and to other tabs when the last subscriber leaves", () => {
    const { accountSession, removeListener, stopHearingTabs } = setUp();

    accountSession.subscribe(() => undefined)();

    expect(removeListener).toHaveBeenCalledOnce();
    expect(stopHearingTabs).toHaveBeenCalledOnce();
  });

  // Pins that a tab left open beside the one that signed out does not go on showing the account.
  // Clerk's answer to a reload changes what it knows, and not the session that it shows.
  it("signs out when a tab has, once Clerk's server says that the session has ended", async () => {
    const { accountSession, clerkSays, endOnServer, reload, setActive, signOutInTab } = setUp();
    accountSession.subscribe(() => undefined);
    clerkSays(activeSession());

    reload.mockRejectedValueOnce(new Error("offline"));
    signOutInTab();
    await vi.waitFor(() => {
      expect(reload).toHaveBeenCalledOnce();
    });
    signOutInTab();
    await vi.waitFor(() => {
      expect(reload).toHaveBeenCalledTimes(2);
    });
    expect(accountSession.getSnapshot()).toEqual(SIGNED_IN);

    endOnServer();
    signOutInTab();
    await vi.waitFor(() => {
      expect(accountSession.getSnapshot()).toEqual(SIGNED_OUT);
    });
    expect(setActive).toHaveBeenCalledExactlyOnceWith({ session: null });

    signOutInTab();
    expect(reload).toHaveBeenCalledTimes(3);
  });
});

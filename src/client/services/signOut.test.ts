import { afterEach, describe, expect, it, vi } from "vitest";

import { NoAnswerError } from "./endSession";
import { setSessionSource } from "./sessionToken";
import {
  createSignOut,
  TURN_OFF_LIMIT_MS,
  TURN_ON_LIMIT_MS,
  type SignOutEnvironment,
} from "./signOut";
import type { TurnAlertsState } from "./turnAlerts";

afterEach(() => {
  setSessionSource(null);
  vi.useRealTimers();
});

function clerkSays(isSignedIn: boolean): void {
  setSessionSource({ isLoaded: true, isSignedIn, getToken: () => Promise.resolve(null) });
}

/** Alerts that go on and off as asked, until a test says not. */
function setUp(on = true) {
  let state: TurnAlertsState = { type: "ready", on, busy: false, failed: false };
  const set = (next: boolean): void => {
    state = { type: "ready", on: next, busy: false, failed: false };
  };
  const alerts = {
    set,
    getSnapshot: () => state,
    start: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    turnOn: vi.fn<() => Promise<void>>(() => {
      set(true);

      return Promise.resolve();
    }),
    turnOff: vi.fn<() => Promise<boolean>>(() => {
      set(false);

      return Promise.resolve(true);
    }),
  };
  const ended = Promise.withResolvers<undefined>();
  const environment: SignOutEnvironment = {
    alerts,
    end: async (beforehand) => {
      await beforehand();
      await ended.promise;
    },
  };
  const clearDevice = vi.fn<() => void>();

  return {
    alerts,
    clearDevice,
    ended,
    environment,
    fail: () => {
      ended.reject(new Error("offline"));
    },
    service: createSignOut(clearDevice),
  };
}

describe("createSignOut", () => {
  it("switches alerts off, and clears the device once the session has ended", async () => {
    const { alerts, clearDevice, ended, environment, service } = setUp();
    const run = service.run(environment);

    expect(service.getSnapshot()).toEqual({ type: "signingOut" });
    await service.run(environment);
    expect(alerts.turnOff).toHaveBeenCalledOnce();
    expect(clearDevice).not.toHaveBeenCalled();

    ended.resolve(undefined);
    await run;
    expect(service.getSnapshot()).toEqual({ type: "idle" });
    expect(clearDevice).toHaveBeenCalledOnce();
    expect(alerts.turnOn).not.toHaveBeenCalled();
  });

  // Whoever stays signed in would otherwise wait for a turn that nothing tells them of.
  it("switches alerts on again when the session did not end", async () => {
    const { alerts, clearDevice, environment, fail, service } = setUp();
    fail();
    await service.run(environment);

    expect(alerts.getSnapshot()).toMatchObject({ on: true });
    expect(service.getSnapshot()).toEqual({ type: "failed", alertsLost: false });
    expect(clearDevice).not.toHaveBeenCalled();
  });

  it("says so when it could not switch them on again", async () => {
    const { alerts, environment, fail, service } = setUp();
    alerts.turnOn.mockResolvedValue(undefined);
    fail();
    await service.run(environment);

    expect(service.getSnapshot()).toEqual({ type: "failed", alertsLost: true });
  });

  it("leaves alerts alone that were off, or that would not go off", async () => {
    const wereOff = setUp(false);
    wereOff.fail();
    await wereOff.service.run(wereOff.environment);
    expect(wereOff.alerts.turnOn).not.toHaveBeenCalled();
    expect(wereOff.service.getSnapshot()).toEqual({ type: "failed", alertsLost: false });

    const stayOn = setUp();
    stayOn.alerts.turnOff.mockResolvedValue(false);
    stayOn.ended.resolve(undefined);
    await stayOn.service.run(stayOn.environment);
    expect(stayOn.alerts.turnOn).not.toHaveBeenCalled();
    expect(stayOn.service.getSnapshot()).toEqual({ type: "failed", alertsLost: false });
    expect(stayOn.clearDevice).not.toHaveBeenCalled();
  });

  // Pins that a sign-out always ends, and that what the page says of the alerts stays true when a step
  // it gave up on ends later.
  it("gives up on alerts that are slow to go off, and switches them on again if they do", async () => {
    vi.useFakeTimers();
    clerkSays(true);
    const { alerts, environment, service } = setUp();
    const off = Promise.withResolvers<boolean>();
    alerts.turnOff.mockReturnValue(off.promise);

    const run = service.run(environment);
    await vi.advanceTimersByTimeAsync(TURN_OFF_LIMIT_MS + TURN_ON_LIMIT_MS);
    await run;
    expect(service.getSnapshot()).toEqual({ type: "failed", alertsLost: false });
    expect(alerts.turnOn).not.toHaveBeenCalled();

    alerts.set(false);
    off.resolve(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(alerts.getSnapshot()).toMatchObject({ on: true });
    expect(service.getSnapshot()).toEqual({ type: "failed", alertsLost: false });
  });

  it("gives up on alerts that are slow to come on, and says so once they do", async () => {
    vi.useFakeTimers();
    const { alerts, environment, fail, service } = setUp();
    const on = Promise.withResolvers<undefined>();
    alerts.turnOn.mockReturnValue(on.promise);
    fail();

    const run = service.run(environment);
    await vi.advanceTimersByTimeAsync(TURN_ON_LIMIT_MS);
    await run;
    expect(service.getSnapshot()).toEqual({ type: "failed", alertsLost: true });

    alerts.set(true);
    on.resolve(undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(service.getSnapshot()).toEqual({ type: "failed", alertsLost: false });
  });

  // Pins that nobody else's turns come to a device because of a sign-out that it gave up on.
  it("leaves alerts off that go off after the session has ended", async () => {
    vi.useFakeTimers();
    clerkSays(true);
    const { alerts, environment, service } = setUp();
    const off = Promise.withResolvers<boolean>();
    alerts.turnOff.mockReturnValue(off.promise);
    const run = service.run(environment);
    await vi.advanceTimersByTimeAsync(TURN_OFF_LIMIT_MS + TURN_ON_LIMIT_MS);
    await run;

    clerkSays(false);
    alerts.set(false);
    off.resolve(true);
    await vi.advanceTimersByTimeAsync(0);

    expect(alerts.turnOn).not.toHaveBeenCalled();
    expect(service.getSnapshot()).toEqual({ type: "idle" });
  });

  it("keeps a failure for whoever left before it, and puts away one they have seen", async () => {
    const { environment, fail, service } = setUp();
    service.pageShown();
    const run = service.run(environment);
    service.markLeft();
    expect(service.getSnapshot()).toEqual({ type: "signingOut" });
    fail();
    await run;
    expect(service.getSnapshot().type).toBe("failed");
    expect(service.failedUnseen.getSnapshot()).toBe(true);

    service.pageShown();
    expect(service.getSnapshot().type).toBe("failed");
    expect(service.failedUnseen.getSnapshot()).toBe(false);
    service.markLeft();
    expect(service.getSnapshot()).toEqual({ type: "idle" });
  });

  it("has nothing unseen in a failure that its page shows", async () => {
    const { environment, fail, service } = setUp();
    service.pageShown();
    fail();
    await service.run(environment);

    expect(service.failedUnseen.getSnapshot()).toBe(false);
  });

  it("puts a failure away for whoever has read of it on another page", async () => {
    const { environment, fail, service } = setUp();
    fail();
    await service.run(environment);
    expect(service.failedUnseen.getSnapshot()).toBe(true);

    service.putAway();
    expect(service.failedUnseen.getSnapshot()).toBe(false);
    expect(service.getSnapshot()).toEqual({ type: "idle" });
  });

  // Pins that what is on the device goes whenever the session may have gone, as the person asked, and
  // at no later time: what they write after being told that it failed is theirs to find again.
  it.each([
    ["clears the device when nobody answered", new NoAnswerError("lost"), 1],
    ["keeps what is on the device when they are still signed in", new Error("still there"), 0],
  ])("%s, and never clears it later", async (_case, error, timesCleared) => {
    clerkSays(true);
    const { clearDevice, ended, environment, service } = setUp();
    ended.reject(error);
    await service.run(environment);
    expect(service.getSnapshot()).toEqual({ type: "failed", alertsLost: false });
    expect(clearDevice).toHaveBeenCalledTimes(timesCleared);

    clerkSays(false);
    expect(clearDevice).toHaveBeenCalledTimes(timesCleared);
  });

  it("has signed them out when the session ends before the failure is told", async () => {
    clerkSays(true);
    const { alerts, clearDevice, environment, fail, service } = setUp();
    alerts.turnOn.mockImplementation(() => {
      alerts.set(true);
      clerkSays(false);

      return Promise.resolve();
    });
    fail();
    await service.run(environment);

    expect(service.getSnapshot()).toEqual({ type: "idle" });
    expect(service.failedUnseen.getSnapshot()).toBe(false);
    expect(clearDevice).toHaveBeenCalledOnce();
    expect(alerts.getSnapshot()).toMatchObject({ on: false });
  });

  // Pins that a signed-out device stops getting that person's turns. The Worker takes them off the
  // account only when the registration is sent again, which must come before it is dropped here.
  it("switches off again the alerts it switched back on, once that session ends", async () => {
    clerkSays(true);
    const { alerts, environment, fail, service } = setUp();
    fail();
    await service.run(environment);
    expect(alerts.getSnapshot()).toMatchObject({ on: true });
    alerts.turnOff.mockClear();

    clerkSays(false);
    await vi.waitFor(() => {
      expect(alerts.getSnapshot()).toMatchObject({ on: false });
    });
    expect(alerts.start).toHaveBeenCalledBefore(alerts.turnOff);
  });

  it("switches off alerts that would not go off, when the session ends all the same", async () => {
    clerkSays(true);
    const { alerts, environment, service } = setUp();
    alerts.turnOff.mockImplementationOnce(() => {
      clerkSays(false);

      return Promise.resolve(false);
    });
    await service.run(environment);

    expect(service.getSnapshot()).toEqual({ type: "idle" });
    expect(alerts.getSnapshot()).toMatchObject({ on: false });
  });

  it("leaves alone the alerts and the words of a session that ends by itself", async () => {
    clerkSays(true);
    const { alerts, clearDevice } = setUp();
    clerkSays(false);
    await Promise.resolve();

    expect(clearDevice).not.toHaveBeenCalled();
    expect(alerts.start).not.toHaveBeenCalled();
  });

  it("puts a failure away once the session has changed", async () => {
    const { environment, fail, service } = setUp();
    fail();
    await service.run(environment);

    setSessionSource({ isLoaded: true, isSignedIn: true, getToken: () => Promise.resolve("a") });
    expect(service.getSnapshot()).toEqual({ type: "idle" });
    expect(service.failedUnseen.getSnapshot()).toBe(false);
  });
});

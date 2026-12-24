import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { AppUpdate } from "./appUpdate";
import {
  createNativeAppUpdate,
  createWatchedAppUpdate,
  useAppUpdateState,
  type NativeAppUpdateEnvironment,
} from "./nativeAppUpdate";

function setUp(
  options: {
    isEnabled?: boolean;
    isAvailable?: boolean;
    checkFails?: boolean;
    fetchFails?: boolean;
    isNew?: boolean;
    reloadFails?: boolean;
  } = {},
) {
  const stateListeners: ((state: string) => void)[] = [];
  const environment = {
    isEnabled: options.isEnabled ?? true,
    checkForUpdate: vi.fn<NativeAppUpdateEnvironment["checkForUpdate"]>(() =>
      options.checkFails === true
        ? Promise.reject(new Error("offline"))
        : Promise.resolve({ isAvailable: options.isAvailable ?? true }),
    ),
    fetchUpdate: vi.fn<NativeAppUpdateEnvironment["fetchUpdate"]>(() =>
      options.fetchFails === true
        ? Promise.reject(new Error("offline"))
        : Promise.resolve({ isNew: options.isNew ?? true }),
    ),
    reload: vi.fn<NativeAppUpdateEnvironment["reload"]>(() =>
      options.reloadFails === true ? Promise.reject(new Error("refused")) : Promise.resolve(),
    ),
    onAppStateChange: vi.fn<NativeAppUpdateEnvironment["onAppStateChange"]>((listener) => {
      stateListeners.push(listener);
    }),
  };
  const appUpdate = createNativeAppUpdate(environment);
  const notified = vi.fn<() => void>();
  appUpdate.subscribe(notified);

  return {
    appUpdate,
    environment,
    notified,
    changeState: (state: string) => {
      for (const listener of stateListeners) {
        listener(state);
      }
    },
    becomeActive: () => {
      for (const listener of stateListeners) {
        listener("active");
      }
    },
  };
}

describe("createNativeAppUpdate", () => {
  // Pins the happy path: a found update is downloaded before the notice shows, listeners hear
  // about it once, and applying restarts the app. Showing the notice before the download would
  // restart into the old build.
  it("downloads an update it finds, then reports it ready and reloads on apply", async () => {
    const { appUpdate, environment, notified } = setUp();

    await appUpdate.start();

    expect(environment.fetchUpdate).toHaveBeenCalledTimes(1);
    expect(appUpdate.getSnapshot()).toBe(true);
    expect(notified).toHaveBeenCalledTimes(1);

    await appUpdate.apply();

    expect(environment.reload).toHaveBeenCalledTimes(1);
  });

  // Pins that nothing is fetched or reported when the server has nothing newer.
  it("stays quiet when no update is available", async () => {
    const { appUpdate, environment, notified } = setUp({ isAvailable: false });

    await appUpdate.start();

    expect(environment.fetchUpdate).not.toHaveBeenCalled();
    expect(appUpdate.getSnapshot()).toBe(false);
    expect(notified).not.toHaveBeenCalled();
  });

  // Pins the development no-op: with updates disabled the check would reject, and a reload
  // would restart the dev client for nothing.
  it("does nothing when updates are disabled", async () => {
    const { appUpdate, environment, becomeActive } = setUp({ isEnabled: false });

    await appUpdate.start();
    becomeActive();
    await appUpdate.apply();

    expect(environment.checkForUpdate).not.toHaveBeenCalled();
    expect(environment.reload).not.toHaveBeenCalled();
    expect(appUpdate.getSnapshot()).toBe(false);
  });

  // Pins that an offline check or failed download is swallowed and retried at the next
  // foreground, and that a later success is still reported.
  it.each([{ checkFails: true }, { fetchFails: true }])(
    "does not report a failed check or download, and retries when the app returns to the foreground (%o)",
    async (failure) => {
      const { appUpdate, environment, becomeActive } = setUp(failure);

      await appUpdate.start();

      expect(appUpdate.getSnapshot()).toBe(false);

      environment.checkForUpdate.mockResolvedValue({ isAvailable: true });
      environment.fetchUpdate.mockResolvedValue({ isNew: true });
      becomeActive();
      await vi.waitFor(() => {
        expect(appUpdate.getSnapshot()).toBe(true);
      });
    },
  );

  // Pins that a second foreground while a check runs asks the server nothing more.
  it("does not start a second check while one runs", async () => {
    const { appUpdate, environment, becomeActive } = setUp();

    const starting = appUpdate.start();
    becomeActive();
    await starting;

    expect(environment.checkForUpdate).toHaveBeenCalledTimes(1);
  });

  // Pins that applying with nothing downloaded does not restart the app.
  it("does not reload on apply when no update is waiting", async () => {
    const { appUpdate, environment } = setUp({ isAvailable: false });

    await appUpdate.start();
    await appUpdate.apply();

    expect(environment.reload).not.toHaveBeenCalled();
  });

  it("stops notifying a listener that unsubscribed", async () => {
    const { appUpdate, notified } = setUp();
    const other = vi.fn<() => void>();
    appUpdate.subscribe(other)();

    await appUpdate.start();

    expect(notified).toHaveBeenCalledTimes(1);
    expect(other).not.toHaveBeenCalled();
  });
});

describe("createNativeAppUpdate, update already downloaded or reload refused", () => {
  // Pins that a download with nothing new to launch does not raise the notice: expo-updates
  // resolves it with `isNew: false`, and restarting then would land on the same build.
  it("stays quiet when the download holds nothing new", async () => {
    const { appUpdate, notified } = setUp({ isNew: false });

    await appUpdate.start();

    expect(appUpdate.getSnapshot()).toBe(false);
    expect(notified).not.toHaveBeenCalled();
  });

  // Pins that a refused restart is told to whoever asked for it, so that the update screen can say so
  // at once, and that the notice stays so the person can tap again.
  it("rejects when the reload is refused and keeps the update waiting", async () => {
    const { appUpdate, environment } = setUp({ reloadFails: true });
    await appUpdate.start();

    await expect(appUpdate.apply()).rejects.toBeInstanceOf(Error);

    expect(environment.reload).toHaveBeenCalledTimes(1);
    expect(appUpdate.getSnapshot()).toBe(true);
  });

  // Pins that a check asked for by a screen, not by the foreground, does the same work.
  it("checks on demand, and not at all when updates are disabled", async () => {
    const enabled = setUp();
    await enabled.appUpdate.start();
    await enabled.appUpdate.checkForUpdate();

    expect(enabled.environment.checkForUpdate).toHaveBeenCalledTimes(2);

    const disabled = setUp({ isEnabled: false });
    await disabled.appUpdate.checkForUpdate();

    expect(disabled.environment.checkForUpdate).not.toHaveBeenCalled();
  });
});

describe("useAppUpdateState", () => {
  // Pins that the hook follows the update's snapshot and hands back its apply function. Without it
  // a store app's bar would never show or act.
  it("reports readiness and exposes apply", async () => {
    const { appUpdate } = setUp();
    const { result } = renderHook(() => useAppUpdateState(appUpdate));

    expect(result.current.updateReady).toBe(false);
    expect(result.current.applyUpdate).toBe(appUpdate.apply);

    await act(async () => {
      await appUpdate.checkForUpdate();
    });

    expect(result.current.updateReady).toBe(true);
  });
});

describe("createNativeAppUpdate, repeated starts and later updates", () => {
  // Pins that a second start, as when the root layout remounts, adds no second listener and no
  // second check. Without it each remount would stack another foreground listener.
  it("starts only once", async () => {
    const { appUpdate, environment, becomeActive } = setUp();

    await appUpdate.start();
    await appUpdate.start();

    expect(environment.checkForUpdate).toHaveBeenCalledTimes(1);

    becomeActive();
    await vi.waitFor(() => {
      expect(environment.checkForUpdate).toHaveBeenCalledTimes(2);
    });

    expect(environment.onAppStateChange).toHaveBeenCalledTimes(1);
  });

  // Pins that only coming to the foreground checks: going to the background must not.
  it("ignores state changes other than becoming active", async () => {
    const { appUpdate, environment, changeState } = setUp({ isAvailable: false });
    await appUpdate.start();

    changeState("background");
    changeState("inactive");
    await Promise.resolve();

    expect(environment.checkForUpdate).toHaveBeenCalledTimes(1);
  });

  // Pins that an update published after one is already waiting is still fetched, so a broken or
  // too-old waiting update does not block its fix until the next restart, and that listeners
  // hear about the first only.
  it("keeps checking while an update waits, fetching a newer one without a second notice", async () => {
    const { appUpdate, environment, notified, becomeActive } = setUp();
    await appUpdate.start();

    becomeActive();
    await vi.waitFor(() => {
      expect(environment.fetchUpdate).toHaveBeenCalledTimes(2);
    });

    expect(environment.checkForUpdate).toHaveBeenCalledTimes(2);
    expect(appUpdate.getSnapshot()).toBe(true);
    expect(notified).toHaveBeenCalledTimes(1);
  });
});

describe("createNativeAppUpdate, first subscriber", () => {
  // Pins what starts the checks: nothing else in the app calls `start`.
  it("looks for an update once, however many subscribe", () => {
    const { appUpdate, environment } = setUp();

    appUpdate.subscribe(() => undefined);

    expect(environment.checkForUpdate).toHaveBeenCalledOnce();
    expect(environment.onAppStateChange).toHaveBeenCalledOnce();
  });
});

describe("createWatchedAppUpdate", () => {
  // Pins the re-check while the update screen shows: the fix is published minutes after the
  // minimum level is raised, so one check on opening would miss it. It must stop when the screen
  // goes, or the app would keep calling the update server.
  it("checks at once and every minute while someone subscribes, then stops", () => {
    vi.useFakeTimers();
    const checkForUpdate = vi.fn<() => Promise<void>>(() => Promise.resolve());
    const leave = vi.fn<() => void>();
    const listener = vi.fn<() => void>();
    const appUpdate = {
      ...setUp().appUpdate,
      checkForUpdate,
      subscribe: vi.fn<AppUpdate["subscribe"]>(() => leave),
    };
    const stop = createWatchedAppUpdate(appUpdate).subscribe(listener);

    expect(appUpdate.subscribe).toHaveBeenCalledExactlyOnceWith(listener);
    expect(checkForUpdate).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(59_999);
    expect(checkForUpdate).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    expect(checkForUpdate).toHaveBeenCalledTimes(2);

    stop();
    vi.advanceTimersByTime(180_000);

    expect(checkForUpdate).toHaveBeenCalledTimes(2);
    expect(leave).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createAppUpdate,
  type AppUpdateEnvironment,
  type ServiceWorkerHandle,
  type ServiceWorkerRegistrationHandle,
} from "./appUpdate";

const HOUR_MS = 60 * 60 * 1000;
const HANDOVER_TIMEOUT_MS = 10_000;

type Listener = () => void;

function setUp(
  options: {
    waitingAtRegister?: boolean;
    updateFails?: boolean;
    foundByUpdate?: boolean;
    registerFails?: boolean;
    firstVisit?: boolean;
  } = {},
) {
  const listeners = new Map<string, Listener[]>();
  const stateListeners: Listener[] = [];
  const build = {
    state: "installing",
    addEventListener: (_type: "statechange", listener: Listener) => {
      stateListeners.push(listener);
    },
  };
  const unregister = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
  const registration: ServiceWorkerRegistrationHandle = {
    active: options.firstVisit === true ? null : {},
    waiting: options.waitingAtRegister === true ? {} : null,
    installing: null,
    unregister,
  };
  const worker = {
    register: vi
      .fn<ServiceWorkerHandle["register"]>()
      .mockImplementation(() =>
        options.registerFails === true
          ? Promise.reject(new Error("refused"))
          : Promise.resolve(registration),
      ),
    update: vi.fn<ServiceWorkerHandle["update"]>(() => {
      if (options.updateFails === true) {
        return Promise.reject(new Error("offline"));
      }
      if (options.foundByUpdate === true) {
        registration.installing = build;
      }

      return Promise.resolve();
    }),
    messageSkipWaiting: vi.fn<() => void>(),
    addEventListener: vi.fn<ServiceWorkerHandle["addEventListener"]>((type, listener) => {
      listeners.set(type, [...(listeners.get(type) ?? []), listener]);
    }),
  } satisfies ServiceWorkerHandle;
  let becameVisible: Listener | undefined;
  const environment = {
    worker,
    deleteCaches: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    reload: vi.fn<() => void>(),
    onBecameVisible: vi.fn<AppUpdateEnvironment["onBecameVisible"]>((listener) => {
      becameVisible = listener;
    }),
  } satisfies AppUpdateEnvironment;

  return {
    appUpdate: createAppUpdate(environment),
    environment,
    worker,
    registration: { unregister },
    finishInstalling: () => {
      build.state = "installed";
      registration.installing = null;
      registration.waiting = {};
      stateListeners.forEach((listener) => {
        listener();
      });
    },
    failInstalling: () => {
      build.state = "redundant";
      registration.installing = null;
      stateListeners.forEach((listener) => {
        listener();
      });
    },
    fire: (type: string) => {
      listeners.get(type)?.forEach((listener) => {
        listener();
      });
    },
    switchElsewhere: () => {
      registration.waiting = null;
    },
    becomeVisible: () => becameVisible?.(),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createAppUpdate", () => {
  it("does nothing without a service worker, and applying clears the caches and reloads", async () => {
    const environment = {
      worker: undefined,
      deleteCaches: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
      reload: vi.fn<() => void>(),
      onBecameVisible: vi.fn<AppUpdateEnvironment["onBecameVisible"]>(),
    } satisfies AppUpdateEnvironment;
    const appUpdate = createAppUpdate(environment);

    await appUpdate.start();
    await appUpdate.apply();

    expect(environment.onBecameVisible).not.toHaveBeenCalled();
    expect(appUpdate.getSnapshot()).toBe(false);
    expect(environment.deleteCaches).toHaveBeenCalledTimes(1);
    expect(environment.reload).toHaveBeenCalledTimes(1);
  });

  it("registers the worker once started, with no update waiting", async () => {
    const { appUpdate, worker } = setUp();

    await appUpdate.start();

    expect(worker.register).toHaveBeenCalledTimes(1);
    expect(appUpdate.getSnapshot()).toBe(false);
  });

  it("carries on without a service worker when the browser refuses to register one", async () => {
    const { appUpdate, worker, environment, becomeVisible } = setUp({ registerFails: true });

    await expect(appUpdate.start()).resolves.toBeUndefined();
    becomeVisible();
    await vi.advanceTimersByTimeAsync(HOUR_MS);

    expect(appUpdate.getSnapshot()).toBe(false);
    expect(environment.onBecameVisible).not.toHaveBeenCalled();
    expect(worker.update).not.toHaveBeenCalled();

    await appUpdate.apply();

    expect(environment.deleteCaches).toHaveBeenCalledTimes(1);
    expect(environment.reload).toHaveBeenCalledTimes(1);
  });

  it("reports an update when the worker says one is waiting, and tells every subscriber", async () => {
    const { appUpdate, fire } = setUp();
    const first = vi.fn<() => void>();
    const second = vi.fn<() => void>();
    appUpdate.subscribe(first);
    appUpdate.subscribe(second);
    await appUpdate.start();

    fire("waiting");

    expect(appUpdate.getSnapshot()).toBe(true);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("stops telling a subscriber that unsubscribed", async () => {
    const { appUpdate, fire } = setUp();
    const listener = vi.fn<() => void>();
    const unsubscribe = appUpdate.subscribe(listener);
    await appUpdate.start();

    unsubscribe();
    fire("waiting");

    expect(listener).not.toHaveBeenCalled();
  });

  it("reports an update that was already waiting when the page loaded", async () => {
    const { appUpdate } = setUp({ waitingAtRegister: true });

    await appUpdate.start();

    expect(appUpdate.getSnapshot()).toBe(true);
  });

  // Pins the on-demand check that a screen can ask for, and that being offline does not reject.
  it("checks for an update on demand and swallows a failed check", async () => {
    const { appUpdate, worker } = setUp({ updateFails: true });
    await appUpdate.start();

    await expect(appUpdate.checkForUpdate()).resolves.toBeUndefined();

    expect(worker.update).toHaveBeenCalledTimes(1);
  });

  it("checks for an update when the page becomes visible and every hour", async () => {
    const { appUpdate, worker, becomeVisible } = setUp();
    await appUpdate.start();
    expect(worker.update).not.toHaveBeenCalled();

    becomeVisible();
    expect(worker.update).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(HOUR_MS - 1);
    expect(worker.update).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    expect(worker.update).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(worker.update).toHaveBeenCalledTimes(3);
  });

  it("carries on when a check fails, as it does offline", async () => {
    const { appUpdate, worker, becomeVisible } = setUp({ updateFails: true });
    await appUpdate.start();

    becomeVisible();
    await vi.advanceTimersByTimeAsync(HOUR_MS);

    expect(worker.update).toHaveBeenCalledTimes(2);
  });

  it("applies a waiting update by telling it to take over, and reloads once it has", async () => {
    const { appUpdate, worker, registration, environment, fire } = setUp({
      waitingAtRegister: true,
    });
    await appUpdate.start();

    const applied = appUpdate.apply();
    await vi.advanceTimersByTimeAsync(0);

    expect(worker.update).toHaveBeenCalledTimes(1);
    expect(worker.messageSkipWaiting).toHaveBeenCalledTimes(1);
    expect(environment.reload).not.toHaveBeenCalled();

    fire("controlling");
    await applied;

    expect(environment.reload).toHaveBeenCalledTimes(1);
    expect(registration.unregister).not.toHaveBeenCalled();
    expect(environment.deleteCaches).not.toHaveBeenCalled();
  });

  it("offers a reload, and only reloads, once another tab has switched to the new build", async () => {
    const { appUpdate, environment, registration, worker, fire } = setUp();
    const heard = vi.fn<() => void>();
    appUpdate.subscribe(heard);
    await appUpdate.start();

    fire("controlling");

    expect(heard).toHaveBeenCalledTimes(1);
    expect(appUpdate.getSnapshot()).toBe(true);
    expect(environment.reload).not.toHaveBeenCalled();

    await appUpdate.apply();

    expect(environment.reload).toHaveBeenCalledTimes(1);
    // Unregistering would switch this browser's turn notifications off.
    expect(registration.unregister).not.toHaveBeenCalled();
    expect(worker.messageSkipWaiting).not.toHaveBeenCalled();
  });

  it("only reloads when another tab switches while this one is still checking", async () => {
    const { appUpdate, environment, registration, worker, fire, switchElsewhere } = setUp({
      waitingAtRegister: true,
    });
    await appUpdate.start();
    const check = Promise.withResolvers<undefined>();
    worker.update.mockReturnValueOnce(check.promise);

    const applied = appUpdate.apply();
    // The page hears of the takeover only later.
    switchElsewhere();
    check.resolve(undefined);
    await applied;
    fire("controlling");

    expect(environment.reload).toHaveBeenCalledTimes(1);
    expect(registration.unregister).not.toHaveBeenCalled();
  });

  it("hands over to a build that is newer still, after another tab has switched", async () => {
    const { appUpdate, environment, registration, worker, fire, finishInstalling } = setUp({
      foundByUpdate: true,
    });
    await appUpdate.start();
    fire("controlling");

    const applied = appUpdate.apply();
    await vi.advanceTimersByTimeAsync(0);
    finishInstalling();
    await vi.advanceTimersByTimeAsync(0);
    expect(worker.messageSkipWaiting).toHaveBeenCalledTimes(1);
    fire("controlling");
    await applied;

    expect(environment.reload).toHaveBeenCalledTimes(1);
    expect(registration.unregister).not.toHaveBeenCalled();
  });

  it("offers nothing when the worker of a first visit takes control, but does for the build after it", async () => {
    const { appUpdate, fire } = setUp({ firstVisit: true });
    await appUpdate.start();

    fire("controlling");
    expect(appUpdate.getSnapshot()).toBe(false);

    fire("controlling");
    expect(appUpdate.getSnapshot()).toBe(true);
  });

  it("clears the worker and the caches instead if the waiting build does not take over in time", async () => {
    const { appUpdate, registration, environment } = setUp({ waitingAtRegister: true });
    await appUpdate.start();

    const applied = appUpdate.apply();
    await vi.advanceTimersByTimeAsync(HANDOVER_TIMEOUT_MS - 1);

    expect(environment.reload).not.toHaveBeenCalled();
    expect(registration.unregister).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await applied;

    expect(registration.unregister).toHaveBeenCalledTimes(1);
    expect(environment.deleteCaches).toHaveBeenCalledTimes(1);
    expect(environment.reload).toHaveBeenCalledTimes(1);
  });

  it("reloads once when the build takes over just before the timeout", async () => {
    const { appUpdate, registration, environment, fire } = setUp({ waitingAtRegister: true });
    await appUpdate.start();

    const applied = appUpdate.apply();
    await vi.advanceTimersByTimeAsync(HANDOVER_TIMEOUT_MS - 1);
    fire("controlling");
    await applied;
    await vi.advanceTimersByTimeAsync(HANDOVER_TIMEOUT_MS);

    expect(environment.reload).toHaveBeenCalledTimes(1);
    expect(registration.unregister).not.toHaveBeenCalled();
  });

  it("waits for a build found by the check to finish installing, then hands over to it", async () => {
    const { appUpdate, worker, registration, environment, finishInstalling, fire } = setUp({
      foundByUpdate: true,
    });
    await appUpdate.start();

    const applied = appUpdate.apply();
    await vi.advanceTimersByTimeAsync(HANDOVER_TIMEOUT_MS - 1);

    expect(worker.messageSkipWaiting).not.toHaveBeenCalled();
    expect(registration.unregister).not.toHaveBeenCalled();

    finishInstalling();
    await vi.advanceTimersByTimeAsync(0);

    expect(worker.messageSkipWaiting).toHaveBeenCalledTimes(1);

    fire("controlling");
    await applied;

    expect(environment.reload).toHaveBeenCalledTimes(1);
    expect(environment.deleteCaches).not.toHaveBeenCalled();
  });

  it("clears the worker and the caches if the build found by the check never finishes installing", async () => {
    const { appUpdate, worker, registration, environment } = setUp({ foundByUpdate: true });
    await appUpdate.start();

    const applied = appUpdate.apply();
    await vi.advanceTimersByTimeAsync(HANDOVER_TIMEOUT_MS);
    await applied;

    expect(worker.messageSkipWaiting).not.toHaveBeenCalled();
    expect(registration.unregister).toHaveBeenCalledTimes(1);
    expect(environment.deleteCaches).toHaveBeenCalledTimes(1);
    expect(environment.reload).toHaveBeenCalledTimes(1);
  });

  it("clears the worker and the caches at once if the build found by the check fails to install", async () => {
    const { appUpdate, worker, environment, failInstalling } = setUp({ foundByUpdate: true });
    await appUpdate.start();

    const applied = appUpdate.apply();
    await vi.advanceTimersByTimeAsync(0);
    failInstalling();
    await applied;

    expect(worker.messageSkipWaiting).not.toHaveBeenCalled();
    expect(environment.deleteCaches).toHaveBeenCalledTimes(1);
    expect(environment.reload).toHaveBeenCalledTimes(1);
  });

  it("does not wait for an installing build when one is already waiting", async () => {
    const { appUpdate, worker, fire } = setUp({ waitingAtRegister: true, foundByUpdate: true });
    await appUpdate.start();

    const applied = appUpdate.apply();
    await vi.advanceTimersByTimeAsync(0);

    expect(worker.messageSkipWaiting).toHaveBeenCalledTimes(1);

    fire("controlling");
    await applied;
  });

  it("still applies a waiting update when the check for a newer one fails", async () => {
    const { appUpdate, worker, fire } = setUp({ waitingAtRegister: true, updateFails: true });
    await appUpdate.start();

    const applied = appUpdate.apply();
    await vi.advanceTimersByTimeAsync(0);
    fire("controlling");
    await applied;

    expect(worker.messageSkipWaiting).toHaveBeenCalledTimes(1);
  });

  it("with nothing waiting, applying removes the worker and the caches, then reloads", async () => {
    const { appUpdate, worker, registration, environment } = setUp();
    await appUpdate.start();

    await appUpdate.apply();

    expect(worker.update).toHaveBeenCalledTimes(1);
    expect(worker.messageSkipWaiting).not.toHaveBeenCalled();
    expect(registration.unregister).toHaveBeenCalledTimes(1);
    expect(environment.deleteCaches).toHaveBeenCalledTimes(1);
    expect(environment.reload).toHaveBeenCalledTimes(1);
  });

  it("applying before the worker has registered still clears the caches and reloads", async () => {
    const { appUpdate, worker, environment } = setUp();

    await appUpdate.apply();

    expect(worker.update).not.toHaveBeenCalled();
    expect(environment.deleteCaches).toHaveBeenCalledTimes(1);
    expect(environment.reload).toHaveBeenCalledTimes(1);
  });
});

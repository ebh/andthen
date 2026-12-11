import { useSyncExternalStore } from "react";

import type { AppUpdate } from "./appUpdate";

/** The parts of `expo-updates` and the app's state that `createNativeAppUpdate` uses. */
export interface NativeAppUpdateEnvironment {
  /** False in development and in a build with updates switched off, where nothing can be fetched. */
  isEnabled: boolean;
  /** Asks the update server whether a newer update exists for this build. */
  checkForUpdate(): Promise<{ isAvailable: boolean }>;
  /** Downloads the update that `checkForUpdate` found. `isNew` is false when there is nothing new to launch. */
  fetchUpdate(): Promise<{ isNew: boolean }>;
  /** Restarts the app on the downloaded update. */
  reload(): Promise<void>;
  /** Calls the listener with the app's new state (such as "active" or "background") on each change. */
  onAppStateChange(listener: (state: string) => void): void;
}

/**
 * The store apps' answer to the same questions as the web's service worker: has a newer version
 * been downloaded, and switch to it. `expo-updates` already checks, and may download an update,
 * when the app starts. This checks again at start, to learn of an update that start-up check has
 * already downloaded, and each time the app becomes active, including from iOS's inactive state, because a
 * phone keeps the app alive for days. Only one check runs at a time. It keeps checking after one is waiting, so a newer update replaces a broken
 * one. With updates disabled it does nothing, so a development build is never told to reload.
 */
export function createNativeAppUpdate(environment: NativeAppUpdateEnvironment): AppUpdate {
  const listeners = new Set<() => void>();
  let waiting = false;
  let checking = false;
  let started = false;

  async function checkForUpdate(): Promise<void> {
    if (!environment.isEnabled || checking) {
      return;
    }

    checking = true;
    try {
      const { isAvailable } = await environment.checkForUpdate();
      if (!isAvailable) {
        return;
      }

      const { isNew } = await environment.fetchUpdate();
      if (!isNew) {
        return;
      }

      // A newer update fetched while one waits replaces it, and the notice is already showing.
      if (!waiting) {
        waiting = true;
        for (const listener of listeners) {
          listener();
        }
      }
    } catch {
      // Offline, or the update server is down. The next time the app becomes active tries again.
    } finally {
      checking = false;
    }
  }

  return {
    start() {
      if (!environment.isEnabled || started) {
        return Promise.resolve();
      }

      started = true;
      environment.onAppStateChange((state) => {
        if (state === "active") {
          void checkForUpdate();
        }
      });

      return checkForUpdate();
    },
    checkForUpdate,
    async apply() {
      if (!waiting) {
        return;
      }

      try {
        await environment.reload();
      } catch {
        // The restart was refused. The notice stays, so the person can tap again, and the update
        // still applies at the next cold start.
      }
    },
    subscribe(listener) {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => waiting,
  };
}

/** Whether a newer version is waiting in `appUpdate`, and the function that switches to it. */
export function useAppUpdateState(appUpdate: AppUpdate): {
  updateReady: boolean;
  applyUpdate: () => Promise<void>;
  checkForUpdate: () => Promise<void>;
} {
  const updateReady = useSyncExternalStore(appUpdate.subscribe, appUpdate.getSnapshot);

  return { updateReady, applyUpdate: appUpdate.apply, checkForUpdate: appUpdate.checkForUpdate };
}

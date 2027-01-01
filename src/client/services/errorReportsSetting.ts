import { deviceStorage } from "../platform/platformDeviceStorage";
import { startPlatformErrorReporting } from "../platform/platformErrorReporting";
import type { DeviceStorage } from "./drafts";
import { startErrorReporting, type RunningErrorReports } from "./errorReporting";
import { createStore, type Store } from "./store";

interface ErrorReportsChoice {
  isOn: boolean;
  /** The device keeps the choice. A browser can refuse to, and it is then lost at the next visit. */
  isKept: boolean;
}

interface ErrorReportsSettingEnvironment {
  storage: DeviceStorage;
  /** Gives null in a build that reports nothing. */
  startReports: () => RunningErrorReports | null;
}

export interface ErrorReportsSetting extends Store<ErrorReportsChoice> {
  /** Follows the stored choice, and one made in another tab, for as long as the app runs. */
  start: () => void;
  choose: (isOn: boolean) => void;
}

const KEY = "errorReports";

/** Whether this device sends error reports. It does until someone turns them off. */
export function createErrorReportsSetting({
  storage,
  startReports,
}: ErrorReportsSettingEnvironment): ErrorReportsSetting {
  const stored = (): boolean => storage.read(KEY) !== "off";
  const choice = createStore<ErrorReportsChoice>({ isOn: stored(), isKept: true });
  let reports: RunningErrorReports | null = null;

  // Reports that are off when the app starts are never started, because starting them already sends a
  // request from the iOS app, and any crash that was waiting.
  function follow(isOn: boolean): void {
    if (!isOn) {
      reports?.stop();
    } else if (reports === null) {
      reports = startReports();
    } else {
      reports.resume();
    }
  }

  function set(isOn: boolean): void {
    const isNews = isOn !== choice.getSnapshot().isOn;
    choice.update(() => ({ isOn, isKept: stored() === isOn }));
    // Each resume starts a client, and a stop reaches only the last one.
    if (isNews) {
      follow(isOn);
    }
  }

  return {
    subscribe: choice.subscribe,
    getSnapshot: choice.getSnapshot,
    start() {
      follow(choice.getSnapshot().isOn);
      storage.onChangedElsewhere?.(KEY, () => {
        set(stored());
      });
    },
    choose(isOn) {
      storage.write(KEY, isOn ? "on" : "off");
      set(isOn);
    },
  };
}

export const errorReportsSetting = createErrorReportsSetting({
  storage: deviceStorage,
  startReports: () =>
    startErrorReporting(process.env.EXPO_PUBLIC_POSTHOG_PROJECT_TOKEN, startPlatformErrorReporting),
});

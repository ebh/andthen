import { PostHog } from "posthog-react-native";

import { ERROR_REPORT_HOST } from "../../shared/errorReport";
import { outgoingErrorReport } from "../services/errorReporting";
import { deviceStorage } from "./platformDeviceStorage";

/**
 * Reports errors nobody handled in the store apps, and crashes of the app itself. iOS sends a crash
 * from native code when the app next opens, so it never passes `before_send`.
 */
export function startPlatformErrorReporting(projectToken: string): void {
  const client = new PostHog(projectToken, {
    host: ERROR_REPORT_HOST,
    // Sent at once, not in a batch every 30 seconds: the app may be closed by then.
    flushAt: 1,
    // A report made offline, or as the app goes down, waits here for the next launch.
    customStorage: {
      getItem: (key) => deviceStorage.read(key),
      setItem: (key, value) => {
        deviceStorage.write(key, value);
      },
    },
    personProfiles: "never",
    disableGeoip: true,
    preloadFeatureFlags: false,
    disableSurveys: true,
    setDefaultPersonProperties: false,
    captureAppLifecycleEvents: false,
    capturePushNotificationSubscriptions: false,
    capturePushNotificationOpened: false,
    rageClickConfig: { enabled: false },
    errorTracking: {
      autocapture: {
        uncaughtExceptions: true,
        unhandledRejections: true,
        console: false,
        nativeCrashes: true,
      },
    },
    before_send: (event) => outgoingErrorReport(event, "store-app"),
  });
  void client.ready();
}

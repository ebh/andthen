import { PostHog } from "posthog-react-native";

import { ERROR_REPORT_HOST } from "../../shared/errorReport";
import { outgoingErrorReport, type RunningErrorReports } from "../services/errorReporting";
import { deviceStorage } from "./platformDeviceStorage";

type Fetch = PostHog["fetch"];

/** Takes what waits to be sent once it is stopped, as if it had gone, so that none of it goes later. */
class StoppablePostHog extends PostHog {
  isStopped = false;

  override async fetch(...request: Parameters<Fetch>): ReturnType<Fetch> {
    return this.isStopped ? new Response("{}") : super.fetch(...request);
  }
}

/**
 * Reports errors nobody handled in the store apps, and crashes of the app itself. iOS sends a crash
 * from native code when the app next opens, so it never passes `before_send`.
 */
export function startPlatformErrorReporting(projectToken: string): RunningErrorReports {
  let isOn = true;
  let current = startClient(projectToken);
  let stopping = Promise.resolve();

  return {
    stop() {
      isOn = false;
      if (!current.client.isStopped) {
        stopping = stopClient(current);
      }
    },
    resume() {
      isOn = true;
      void restart();
    },
  };

  // Stopping closes the native half for good, so this takes a new client, once the old one is done.
  async function restart(): Promise<void> {
    try {
      await stopping;
      if (isOn && current.client.isStopped) {
        current = startClient(projectToken);
      }
    } catch (failure) {
      console.error("Error reports not started again", failure);
    }
  }
}

interface RunningClient {
  client: StoppablePostHog;
  storedKeys: ReadonlySet<string>;
}

function startClient(projectToken: string): RunningClient {
  const storedKeys = new Set<string>();
  const client: StoppablePostHog = new StoppablePostHog(projectToken, {
    host: ERROR_REPORT_HOST,
    // Sent at once, not in a batch every 30 seconds: the app may be closed by then.
    flushAt: 1,
    // A report made offline, or as the app goes down, waits here for the next launch.
    customStorage: {
      getItem: (key) => deviceStorage.read(key),
      setItem: (key, value) => {
        storedKeys.add(key);
        if (!client.isStopped) {
          deviceStorage.write(key, value);
        }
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

  return { client, storedKeys };
}

async function stopClient({ client, storedKeys }: RunningClient): Promise<void> {
  client.isStopped = true;
  // The next client would otherwise find what this one still held, and that it was told to stop.
  for (const key of storedKeys) {
    deviceStorage.write(key, "");
  }
  // Stops the native half too: see `patches/` for what it does with a crash that waits.
  await client.optOut();
  // `optOut()` doesn't wait for the native half, which would then close the next client's. Native
  // calls run in order, so the end of a later one that does nothing here tells when it is done.
  await client.unregisterPushNotificationToken();
}

import { useEffect } from "react";

import { startAppInstall } from "../client/appInstall";
import { startAppUpdates } from "../client/appUpdate";
import { startTurnAlerts } from "../client/turnAlerts";

// Not in an effect: the browser can fire `beforeinstallprompt` before React mounts the layout.
startAppInstall();

/**
 * Starts what only a browser can do: registering the service worker for updates, and refreshing
 * the push subscription. The store apps get their own versions of push under #108, so
 * `BrowserServices.native.tsx` starts only the update check. Renders nothing.
 */
export function BrowserServices() {
  useEffect(() => {
    void startAppUpdates();
    void startTurnAlerts();
  }, []);

  return null;
}

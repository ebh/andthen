import { useEffect } from "react";

import { startAppInstall } from "../client/appInstall";
import { startAppUpdates } from "../client/appUpdate";
import { startTurnAlerts } from "../client/turnAlerts";

// Not in an effect: the browser can fire `beforeinstallprompt` before React mounts the layout.
startAppInstall();

/**
 * Starts what only a browser can do: registering the service worker for updates, and refreshing
 * the push subscription. The store apps get their own versions under #101 and #108, so
 * `BrowserServices.native.tsx` starts nothing. Renders nothing.
 */
export function BrowserServices() {
  useEffect(() => {
    void startAppUpdates();
    void startTurnAlerts();
  }, []);

  return null;
}

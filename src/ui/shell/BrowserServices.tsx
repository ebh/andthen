import { useEffect } from "react";

import { startAppInstall } from "../../client/services/appInstall";
import { startAppUpdates } from "../../client/services/appUpdate";
import { startTurnAlerts } from "../../client/services/turnAlerts";

// Not in an effect: the browser can fire `beforeinstallprompt` before React mounts the layout.
startAppInstall();

/**
 * Starts what only a browser can do: registering the service worker for updates, and refreshing
 * the push subscription. The store apps start their own in `BrowserServices.native.tsx`. Renders
 * nothing.
 */
export function BrowserServices() {
  useEffect(() => {
    void startAppUpdates();
    void startTurnAlerts();
  }, []);

  return null;
}

import { useEffect } from "react";

import { startAppUpdates } from "../client/platformAppUpdate";

/**
 * The store apps have no service worker, install prompt or Web Push, so only the over-the-air
 * update check starts. Renders nothing.
 */
export function BrowserServices() {
  useEffect(() => {
    void startAppUpdates();
  }, []);

  return null;
}

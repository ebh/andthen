import { useEffect } from "react";

import { useOpenNotifiedStory } from "../../client/platform/platformNotificationTap";
import { startAppUpdates } from "../../client/platform/platformAppUpdate";
import { startTurnAlerts } from "../../client/services/turnAlerts";

/**
 * The store apps have no service worker or install prompt, so they start the over-the-air update
 * check and the push token refresh, and open the story of a tapped notification. Renders nothing.
 */
export function BrowserServices() {
  useOpenNotifiedStory();
  useEffect(() => {
    void startAppUpdates();
    void startTurnAlerts();
  }, []);

  return null;
}

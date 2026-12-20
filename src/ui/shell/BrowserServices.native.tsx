import { useEffect } from "react";

import { useOpenNotifiedStory } from "../../client/platformNotificationTap";
import { startAppUpdates } from "../../client/platformAppUpdate";
import { startTurnAlerts } from "../../client/turnAlerts";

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

import * as Notifications from "expo-notifications";
import { router } from "expo-router";

import { createNotificationTaps } from "../services/notificationTaps";

/** Opens the story of a tapped notification. `AppNavigator.native.tsx` calls it as pages show. */
export const openNotifiedStory = createNotificationTaps({
  lastTap: () => {
    const response = Notifications.getLastNotificationResponse();

    return response === null
      ? null
      : {
          opensApp: response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER,
          data: response.notification.request.content.data,
        };
  },
  clearLastTap: Notifications.clearLastNotificationResponse,
  onTap: (listener) => {
    Notifications.addNotificationResponseReceivedListener(listener);
  },
  openPage: (path) => {
    router.push(path);
  },
});

import * as Notifications from "expo-notifications";
import { deleteItemAsync, getItemAsync, setItemAsync } from "expo-secure-store";
import { Platform } from "react-native";

import { createAppTurnAlerts } from "../services/appTurnAlerts";
import type { NotificationPermissionState, TurnAlerts } from "../services/turnAlerts";

const PUSH_TOKEN_KEY = "andthen.storeAppPushToken";

// Without a handler iOS shows nothing while the app is open. The live socket already refreshes the
// story, but a banner still tells the writer the turn is theirs if they are on another page.
Notifications.setNotificationHandler({
  handleNotification: () =>
    Promise.resolve({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
});

/** The alerts of an installed app. Android waits for its credentials (#275). */
export function appTurnAlerts(): TurnAlerts {
  return createAppTurnAlerts({
    available: Platform.OS === "ios",
    permission: async () => permissionOf(await Notifications.getPermissionsAsync()),
    requestPermission: async () => permissionOf(await Notifications.requestPermissionsAsync()),
    pushToken: async () => (await Notifications.getExpoPushTokenAsync()).data,
    savedToken: async () => (await getItemAsync(PUSH_TOKEN_KEY)) ?? undefined,
    saveToken: (token) => setItemAsync(PUSH_TOKEN_KEY, token),
    forgetToken: () => deleteItemAsync(PUSH_TOKEN_KEY),
  });
}

function permissionOf({
  status,
}: {
  status: Notifications.PermissionStatus;
}): NotificationPermissionState {
  if (status === Notifications.PermissionStatus.GRANTED) {
    return "granted";
  }

  return status === Notifications.PermissionStatus.DENIED ? "denied" : "default";
}

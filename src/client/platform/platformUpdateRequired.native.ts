import { Linking, Platform } from "react-native";

import { IOS_APP_STORE_URL } from "../logic/appStoreLink";
import { useWatchedAppUpdate } from "./platformAppUpdate.native";

/**
 * What the update screen needs in a store app: the over-the-air update state, and where there is
 * a store page to open, a way to open it. The iPhone app links to its App Store page; the Android
 * app has no store page yet (#121).
 */
export function useUpdateRequired(): ReturnType<typeof useWatchedAppUpdate> & {
  openStore: (() => Promise<void>) | undefined;
} {
  return { ...useWatchedAppUpdate(), openStore: Platform.OS === "ios" ? openAppStore : undefined };
}

function openAppStore(): Promise<void> {
  return Linking.openURL(IOS_APP_STORE_URL);
}

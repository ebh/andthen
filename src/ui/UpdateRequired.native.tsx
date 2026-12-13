import { Linking, Platform } from "react-native";

import { IOS_APP_STORE_URL } from "../client/appStoreLink";
import { useAppUpdate } from "../client/platformAppUpdate";
import { UpdateRequiredScreen } from "./UpdateRequiredScreen";

/**
 * Replaces the whole app once the Worker has refused this build's API level. The iPhone app links
 * to its App Store page; the Android app has no store page yet (#121).
 */
export function UpdateRequired() {
  const openStore = Platform.OS === "ios" ? openAppStore : undefined;

  return <UpdateRequiredScreen {...useAppUpdate()} openStore={openStore} />;
}

function openAppStore(): Promise<void> {
  return Linking.openURL(IOS_APP_STORE_URL);
}

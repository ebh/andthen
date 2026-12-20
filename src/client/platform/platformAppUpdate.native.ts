import { AppState } from "react-native";
import { checkForUpdateAsync, fetchUpdateAsync, isEnabled, reloadAsync } from "expo-updates";

import { createNativeAppUpdate, useAppUpdateState } from "../services/nativeAppUpdate";

const appUpdate = createNativeAppUpdate({
  isEnabled,
  checkForUpdate: checkForUpdateAsync,
  fetchUpdate: fetchUpdateAsync,
  reload: reloadAsync,
  onAppStateChange: (listener) => {
    AppState.addEventListener("change", listener);
  },
});

/** Starts checking for an update published over the air. */
export function startAppUpdates(): Promise<void> {
  return appUpdate.start();
}

export function useAppUpdate(): ReturnType<typeof useAppUpdateState> {
  return useAppUpdateState(appUpdate);
}

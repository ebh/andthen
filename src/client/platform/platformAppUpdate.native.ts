import { AppState } from "react-native";
import { checkForUpdateAsync, fetchUpdateAsync, isEnabled, reloadAsync } from "expo-updates";

import {
  createNativeAppUpdate,
  createWatchedAppUpdate,
  useAppUpdateState,
} from "../services/nativeAppUpdate";

const appUpdate = createNativeAppUpdate({
  isEnabled,
  checkForUpdate: checkForUpdateAsync,
  fetchUpdate: fetchUpdateAsync,
  reload: reloadAsync,
  onAppStateChange: (listener) => {
    AppState.addEventListener("change", listener);
  },
});

const watchedAppUpdate = createWatchedAppUpdate(appUpdate);

/** The over-the-air update state. Its first use starts the checks for one. */
export function useAppUpdate(): ReturnType<typeof useAppUpdateState> {
  return useAppUpdateState(appUpdate);
}

/** The same state for the update screen, which keeps looking for an update while it shows. */
export function useWatchedAppUpdate(): ReturnType<typeof useAppUpdateState> {
  return useAppUpdateState(watchedAppUpdate);
}

import { AppState } from "react-native";

/** Calls `listener` as the person leaves the app or locks the device. */
export function onLeavingApp(listener: () => void): void {
  AppState.addEventListener("change", (state) => {
    if (state !== "active") {
      listener();
    }
  });
}

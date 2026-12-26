import { AppState } from "react-native";

/** Whether the app is behind another app, or the phone is locked. */
export function isAppHidden(): boolean {
  return AppState.currentState === "background";
}

/** Never, as iOS does not tell the app about the network without another native package. */
export function isOffline(): boolean {
  return false;
}

/**
 * Calls `listener` when the person comes back to the app, which is when a phone has often found a
 * signal again. iOS does not tell the app about the network without another native package.
 * Returns a function that stops it.
 */
export function onRetryChance(listener: () => void): () => void {
  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "active") {
      listener();
    }
  });

  return () => {
    subscription.remove();
  };
}

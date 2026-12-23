import { AccessibilityInfo } from "react-native";

import { createStore } from "./store";

export const reduceMotion = createStore(false, () => {
  void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
  const changes = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);

  return () => {
    changes.remove();
  };
});

function setReduceMotion(on: boolean): void {
  reduceMotion.update(() => on);
}

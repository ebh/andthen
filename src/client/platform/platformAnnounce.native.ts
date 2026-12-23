import { AccessibilityInfo } from "react-native";

import { createStore, type Store } from "../services/store";

export const announcement: Store<string> = createStore("");

export function announce(text: string): void {
  AccessibilityInfo.announceForAccessibility(text);
}

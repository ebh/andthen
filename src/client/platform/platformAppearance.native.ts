import { Appearance as SystemAppearance } from "react-native";

import type { Appearance } from "../logic/appearance";

/** Turns what the system draws, such as its menus, alerts, keyboard and status bar. */
export function showAppearance(appearance: Appearance): void {
  SystemAppearance.setColorScheme(appearance === "system" ? "auto" : appearance);
}

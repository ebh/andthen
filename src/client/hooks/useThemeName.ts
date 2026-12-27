import { useColorScheme } from "react-native";

import { themeNameFor } from "../logic/themeName";
import { appearanceSetting } from "../services/appearanceSetting";
import { useStore } from "./useStore";

/** The theme the app is drawn in: the chosen appearance, or the system's scheme. */
export function useThemeName(): "dark" | "light" {
  return themeNameFor(useStore(appearanceSetting), useColorScheme());
}

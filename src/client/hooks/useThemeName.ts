import { useColorScheme } from "react-native";

import { themeNameFor } from "../logic/themeName";

/** The theme the app is drawn in, for a colour that no theme key carries. */
export function useThemeName(): "dark" | "light" {
  return themeNameFor(useColorScheme());
}

import type { ColorSchemeName } from "react-native";

import type { Appearance } from "./appearance";

/**
 * The Tamagui theme for the chosen appearance. `system` takes the device's colour scheme, which is
 * light unless the device asks for dark.
 */
export function themeNameFor(
  appearance: Appearance,
  systemScheme: ColorSchemeName | null,
): "dark" | "light" {
  if (appearance !== "system") {
    return appearance;
  }

  return systemScheme === "dark" ? "dark" : "light";
}

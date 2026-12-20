import type { ColorSchemeName } from "react-native";

/** The Tamagui theme for the device's colour scheme; light unless the device asks for dark. */
export function themeNameFor(scheme: ColorSchemeName | null): "dark" | "light" {
  return scheme === "dark" ? "dark" : "light";
}

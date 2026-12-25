import { Inter_400Regular } from "@expo-google-fonts/inter/400Regular";
import { Inter_600SemiBold } from "@expo-google-fonts/inter/600SemiBold";
import { SourceSerif4_400Regular } from "@expo-google-fonts/source-serif-4/400Regular";
import { SourceSerif4_600SemiBold } from "@expo-google-fonts/source-serif-4/600SemiBold";

/**
 * iOS does not draw text again once its font has loaded, so a page drawn too soon keeps the system's
 * typeface. The fonts are in the app, so the wait is short and the splash screen covers it.
 */
export const WAITS_FOR_FONTS: boolean = true;

export const APP_FONTS = {
  Inter_400Regular,
  Inter_600SemiBold,
  SourceSerif4_400Regular,
  SourceSerif4_600SemiBold,
};

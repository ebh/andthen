import { Inter_400Regular } from "@expo-google-fonts/inter/400Regular";
import { Inter_600SemiBold } from "@expo-google-fonts/inter/600SemiBold";
import { SourceSerif4_400Regular } from "@expo-google-fonts/source-serif-4/400Regular";
import { SourceSerif4_600SemiBold } from "@expo-google-fonts/source-serif-4/600SemiBold";
import { FontDisplay, type FontFamilyDefinition } from "expo-font";

/** A font may take a while to download, and a browser swaps it into text it has already drawn. */
export const WAITS_FOR_FONTS: boolean = false;

/**
 * A browser picks a face by its family and weight, so both weights share the name the Tamagui
 * config gives the family. Under names of their own, it would thicken the regular face instead.
 */
export const APP_FONTS: FontFamilyDefinition[] = [
  family("Inter_400Regular", Inter_400Regular, Inter_600SemiBold),
  family("SourceSerif4_400Regular", SourceSerif4_400Regular, SourceSerif4_600SemiBold),
];

function family(fontFamily: string, regular: number, semibold: number): FontFamilyDefinition {
  return {
    fontFamily,
    fontDefinitions: [
      { path: regular, weight: 400, display: FontDisplay.SWAP },
      { path: semibold, weight: 600, display: FontDisplay.SWAP },
    ],
  };
}

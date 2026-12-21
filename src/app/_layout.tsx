// The stock Switch skin doesn't reset the browser's default button border, so it shows as a 2px outset.
import "@tamagui/core/reset.css";
import "../../tamagui.generated.css";
import { Inter_400Regular } from "@expo-google-fonts/inter/400Regular";
import { Inter_600SemiBold } from "@expo-google-fonts/inter/600SemiBold";
import { SourceSerif4_400Regular } from "@expo-google-fonts/source-serif-4/400Regular";
import { SourceSerif4_600SemiBold } from "@expo-google-fonts/source-serif-4/600SemiBold";
import { ClerkProvider } from "@clerk/expo";
import { tokenCache } from "@clerk/expo/token-cache";
import { FontDisplay, useFonts } from "expo-font";
import { useColorScheme } from "react-native";
import { TamaguiProvider } from "tamagui";
import { z } from "zod";

import { tamaguiConfig } from "../../tamagui.config";
import { themeNameFor } from "../client/logic/themeName";
import { BlocksProvider } from "../client/hooks/useBlocks";
import type { DevDeviceTokenGate as DevDeviceTokenGateType } from "../ui/shell/DevDeviceTokenGate";
import { AddDeviceUserOnLoad } from "../ui/shell/AddDeviceUserOnLoad";
import { BrowserServices } from "../ui/shell/BrowserServices";
import { SafeAreaFrame } from "../ui/shell/SafeAreaFrame";
import { ShareClerkSessionToken } from "../ui/shell/ShareClerkSessionToken";
import { UpdateGate } from "../ui/shell/UpdateGate";
import { UpdateReady } from "../ui/shell/UpdateReady";

// Opens a story from a link with the home page beneath it, so the native back button has somewhere
// to go.
export const unstable_settings = { anchor: "index" };

const publishableKey = readPublishableKey();

// Required inside the `__DEV__` check, not imported: Metro drops the branch and the module with
// it from a release build, which the CI release-export check relies on. A function around the
// check keeps the module in the build, so this stays one expression.
// oxlint-disable typescript/no-require-imports, typescript/no-unsafe-assignment, typescript/no-unsafe-member-access -- `require` is untyped, and an import cannot sit in a branch
const DevDeviceTokenGate: typeof DevDeviceTokenGateType | null = __DEV__
  ? require("../ui/shell/DevDeviceTokenGate").DevDeviceTokenGate
  : null;
// oxlint-enable typescript/no-require-imports, typescript/no-unsafe-assignment, typescript/no-unsafe-member-access

export default function Layout() {
  const scheme = useColorScheme();
  // Render at once and let the fonts swap in. Returning null until they load left the page white
  // for the whole download.
  useFonts({
    Inter_400Regular: { uri: Inter_400Regular, display: FontDisplay.SWAP },
    Inter_600SemiBold: { uri: Inter_600SemiBold, display: FontDisplay.SWAP },
    SourceSerif4_400Regular: { uri: SourceSerif4_400Regular, display: FontDisplay.SWAP },
    SourceSerif4_600SemiBold: { uri: SourceSerif4_600SemiBold, display: FontDisplay.SWAP },
  });

  const app = (
    <>
      <BrowserServices />
      <ShareClerkSessionToken />
      <AddDeviceUserOnLoad />
      <TamaguiProvider config={tamaguiConfig} defaultTheme={themeNameFor(scheme)}>
        <BlocksProvider>
          <SafeAreaFrame>
            <UpdateGate />
            <UpdateReady />
          </SafeAreaFrame>
        </BlocksProvider>
      </TamaguiProvider>
    </>
  );

  return (
    <ClerkProvider publishableKey={publishableKey} {...(tokenCache && { tokenCache })}>
      {DevDeviceTokenGate === null ? app : <DevDeviceTokenGate>{app}</DevDeviceTokenGate>}
    </ClerkProvider>
  );
}

// Read with this exact expression: Expo replaces it with the value when it bundles.
function readPublishableKey(): string {
  return z
    .string({ error: "EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY is not set. See .env." })
    .min(1)
    .parse(process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY);
}

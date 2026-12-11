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
import { useRef } from "react";
import { useColorScheme } from "react-native";
import { ScrollView, TamaguiProvider, YStack } from "tamagui";
import { z } from "zod";

import { tamaguiConfig } from "../../tamagui.config";
import { BlocksProvider } from "../client/useBlocks";
import { AddDeviceUserOnLoad } from "../ui/AddDeviceUserOnLoad";
import { BrowserServices } from "../ui/BrowserServices";
import { PageScrollContext } from "../ui/PageScrollContext";
import { SafeAreaFrame } from "../ui/SafeAreaFrame";
import { ShareClerkSessionToken } from "../ui/ShareClerkSessionToken";
import { UpdateGate } from "../ui/UpdateGate";
import { UpdateReady } from "../ui/UpdateReady";

const publishableKey = readPublishableKey();

export default function Layout() {
  const scheme = useColorScheme();
  const pageScroll = useRef<unknown>(null);
  // Render at once and let the fonts swap in. Returning null until they load left the page white
  // for the whole download.
  useFonts({
    Inter_400Regular: { uri: Inter_400Regular, display: FontDisplay.SWAP },
    Inter_600SemiBold: { uri: Inter_600SemiBold, display: FontDisplay.SWAP },
    SourceSerif4_400Regular: { uri: SourceSerif4_400Regular, display: FontDisplay.SWAP },
    SourceSerif4_600SemiBold: { uri: SourceSerif4_600SemiBold, display: FontDisplay.SWAP },
  });

  return (
    <ClerkProvider publishableKey={publishableKey} {...(tokenCache && { tokenCache })}>
      <BrowserServices />
      <ShareClerkSessionToken />
      <AddDeviceUserOnLoad />
      <TamaguiProvider config={tamaguiConfig} defaultTheme={scheme === "dark" ? "dark" : "light"}>
        {/* Expo's web root fixes the body to the viewport, so the app scrolls inside this ScrollView
          (https://docs.expo.dev/router/reference/static-rendering/#root-html). flexGrow lets a short
          page fill the height; a page root must use `grow={1}`, because `flex={1}` has a zero basis
          and is clamped to the screen height while its content overflows. On iOS,
          `automaticallyAdjustKeyboardInsets` leaves room under the page for the keyboard and
          `keyboardShouldPersistTaps="handled"` lets the first tap on a button land with the
          keyboard up instead of only closing it. The web ignores both. A form scrolls itself
          clear of the keyboard through `PageScrollContext`. Android is not covered. */}
        <BlocksProvider>
          <SafeAreaFrame>
            <PageScrollContext value={pageScroll}>
              <YStack flex={1}>
                <ScrollView
                  ref={(node) => {
                    pageScroll.current = node;
                  }}
                  flex={1}
                  contentContainerStyle={{ flexGrow: 1 }}
                  automaticallyAdjustKeyboardInsets
                  keyboardShouldPersistTaps="handled"
                >
                  <UpdateGate />
                </ScrollView>
                <UpdateReady />
              </YStack>
            </PageScrollContext>
          </SafeAreaFrame>
        </BlocksProvider>
      </TamaguiProvider>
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

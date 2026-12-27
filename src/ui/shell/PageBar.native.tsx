import { Host, Rectangle } from "@expo/ui/swift-ui";
import { foregroundStyle, glassEffect } from "@expo/ui/swift-ui/modifiers";
import { Stack } from "expo-router";
import type { ReactNode } from "react";
import { Platform, StyleSheet, useColorScheme, useWindowDimensions } from "react-native";
import { YStack } from "tamagui";

import { themeNameFor } from "../../client/logic/themeName";
import { EdgeFade } from "./EdgeFade";
import { useScreenInsets } from "./useScreenInsets";

interface PageBarProps {
  hidden: boolean;
  wide: boolean;
  title?: string;
  children: ReactNode;
}

const PHONE_BAR = 54;
const WIDE_BAR = 68;
const GLASS_BOTTOM = 44;
// A line's box starts at least this far above its letters.
const ABOVE_LETTERS = 4;
const BACK_BUTTON_AND_GAPS = 84;
const WIDE_MAX = 440;
// A phone on its side has no top inset, yet iOS 26 still sets its header this far down.
const HEADER_TOP_WITHOUT_INSET = 24;

export function PageBar({ hidden, wide, title, children }: PageBarProps) {
  const { width } = useWindowDimensions();
  const { top } = useScreenInsets();
  const themeName = themeNameFor(useColorScheme());
  // Any lower, and the fade would wash out the first line of a story that is scrolled to its start.
  const fadeEnd = usePageBarRoom(wide) + ABOVE_LETTERS;
  const maxWidth = wide ? WIDE_MAX : width - BACK_BUTTON_AND_GAPS;

  const glass = (
    <YStack maxW={maxWidth} self="center" rounded={22} {...(!HAS_GLASS && FLAT)}>
      {HAS_GLASS && (
        <Host colorScheme={themeName} style={StyleSheet.absoluteFill}>
          <Rectangle modifiers={GLASS} />
        </Host>
      )}
      {children}
    </YStack>
  );

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: !hidden,
          headerTransparent: true,
          headerStyle: CLEAR,
          headerBackButtonDisplayMode: wide ? "default" : "minimal",
          headerTitle: title ?? (() => (children === null ? null : glass)),
        }}
      />
      {/* The header is glass, so the story would show behind it, and behind the clock without it. */}
      {hidden ? (
        <EdgeFade edge="top" height={top} solid />
      ) : (
        <EdgeFade edge="top" height={fadeEnd} fade={fadeEnd - headerTop(top) - GLASS_BOTTOM} />
      )}
    </>
  );
}

const HAS_GLASS = Platform.OS === "ios" && Number.parseInt(Platform.Version, 10) >= 26;
const GLASS = [
  foregroundStyle("transparent"),
  glassEffect({ glass: { variant: "regular", interactive: true }, shape: "capsule" }),
];
const CLEAR = { backgroundColor: "transparent" } as const;
const FLAT = { bg: "background", borderWidth: 1, borderColor: "soft" } as const;

export function usePageBarRoom(wide: boolean): number {
  return headerTop(useScreenInsets().top) + (wide ? WIDE_BAR : PHONE_BAR);
}

function headerTop(topInset: number): number {
  return HAS_GLASS && topInset === 0 ? HEADER_TOP_WITHOUT_INSET : topInset;
}

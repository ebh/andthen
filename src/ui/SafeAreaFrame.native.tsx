import type { ReactNode } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { YStack } from "tamagui";

/**
 * Keeps every screen clear of the status bar, the notch, the home indicator and rounded corners.
 * The page colour fills the insets, so they match the page. Expo Router already provides the
 * safe-area context.
 */
export function SafeAreaFrame({ children }: { children: ReactNode }) {
  const { top, right, bottom, left } = useSafeAreaInsets();

  return (
    <YStack flex={1} bg="background" pt={top} pr={right} pb={bottom} pl={left}>
      {children}
    </YStack>
  );
}

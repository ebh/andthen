import type { ReactNode } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { YStack } from "tamagui";

/**
 * Keeps every screen clear of the home indicator and rounded corners. The top is left to the
 * native header and to each page's `PageScroll`, which clear the status bar and the notch. The
 * page colour fills the insets, so they match the page. Expo Router already provides the
 * safe-area context.
 */
export function SafeAreaFrame({ children }: { children: ReactNode }) {
  const { right, bottom, left } = useSafeAreaInsets();

  return (
    <YStack flex={1} bg="background" pr={right} pb={bottom} pl={left}>
      {children}
    </YStack>
  );
}

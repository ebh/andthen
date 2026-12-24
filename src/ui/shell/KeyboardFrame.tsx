import type { ReactNode } from "react";
import { YStack } from "tamagui";

/**
 * Fills the screen down to the on-screen keyboard. `SafeAreaFrame` ends the page there already in a
 * browser, so there is nothing to make room for.
 */
export function KeyboardFrame({ children }: { children: ReactNode }) {
  return (
    <YStack flex={1} position="relative">
      {children}
    </YStack>
  );
}

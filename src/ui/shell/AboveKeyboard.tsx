import type { ReactNode } from "react";
import { YStack } from "tamagui";

/** Lifts nothing itself in a browser: `SafeAreaFrame` already ends the page above the keyboard. */
export function AboveKeyboard({ children }: { children: ReactNode }) {
  return (
    <YStack position="absolute" l={0} r={0} b={0} pointerEvents="box-none">
      {children}
    </YStack>
  );
}

import type { ReactNode } from "react";
import { YStack } from "tamagui";

/**
 * Pins its children to the bottom of the page. `SafeAreaFrame` ends the page above the on-screen
 * keyboard in a browser, so there is nothing to lift.
 */
export function AboveKeyboard({ children }: { children: ReactNode }) {
  return (
    <YStack position="absolute" l={0} r={0} b={0} pointerEvents="box-none">
      {children}
    </YStack>
  );
}

import type { ReactNode } from "react";
import { YStack } from "tamagui";

export function AboveKeyboard({ children }: { children: ReactNode }) {
  return (
    <YStack position="absolute" l={0} r={0} b={0} pointerEvents="box-none">
      {children}
    </YStack>
  );
}

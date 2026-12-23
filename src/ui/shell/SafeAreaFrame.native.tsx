import type { ReactNode } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { YStack } from "tamagui";

export function SafeAreaFrame({ children }: { children: ReactNode }) {
  const { right, left } = useSafeAreaInsets();

  return (
    <YStack flex={1} bg="background" pr={right} pl={left}>
      {children}
    </YStack>
  );
}

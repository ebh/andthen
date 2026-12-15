import type { ReactNode } from "react";
import { YStack } from "tamagui";

/**
 * A browser window has no status bar or home indicator to keep clear of, so this only fills the
 * window. It must live in `src/ui`: `tamagui build` writes the CSS for `flex={1}` only for files
 * there, and a wrapper with no CSS collapses to zero height and clips the whole page.
 */
export function SafeAreaFrame({ children }: { children: ReactNode }) {
  return <YStack flex={1}>{children}</YStack>;
}

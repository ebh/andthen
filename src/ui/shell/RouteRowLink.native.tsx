import { Link } from "expo-router";
import { YStack } from "tamagui";

import type { RouteRowLinkProps } from "./RouteRowLink";

/**
 * Tamagui's `Anchor` is a native `Text`, and iOS gives a `Text` that holds views an empty
 * accessibility label: VoiceOver and Maestro see a row with no words. A view takes its label from
 * the texts inside it.
 *
 * `disableOptimization` keeps the row tappable in a release build. Tamagui's compiler turns a stack
 * whose styles it can work out, theme and conditional values included, into a plain React Native
 * `View`. It cannot see the `onPress` that `Link asChild` adds as the app runs, and a `View` ignores
 * one. The compiler is off in development, so development does not show this.
 */
export function RouteRowLink({ href, children }: RouteRowLinkProps) {
  return (
    <Link href={href} asChild>
      <YStack role="link" flex={1} disableOptimization>
        {children}
      </YStack>
    </Link>
  );
}

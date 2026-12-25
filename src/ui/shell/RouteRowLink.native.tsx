import { Link } from "expo-router";
import { Pressable } from "react-native";
import { YStack } from "tamagui";

import type { RouteRowLinkProps } from "./RouteRowLink";

/** The fade of a Tamagui button. */
const PRESSED_OPACITY = 0.7;

const FILLS_THE_ROW = { flexGrow: 1, flexShrink: 1 } as const;

/**
 * Tamagui's `Anchor` is a native `Text`, and iOS gives a `Text` that holds views an empty
 * accessibility label: VoiceOver and Maestro see a row with no words. A `Pressable` is a view, so it
 * takes its label from the texts inside it.
 *
 * The stack inside draws the press: `Link asChild` drops a `style` that is a function.
 */
export function RouteRowLink({ href, children, isButton = false }: RouteRowLinkProps) {
  return (
    <Link href={href} asChild>
      <Pressable role="link" style={FILLS_THE_ROW}>
        {({ pressed }) => (
          <YStack
            {...(isButton
              ? { opacity: pressed ? PRESSED_OPACITY : 1 }
              : { bg: pressed ? "highlight" : "transparent" })}
          >
            {children}
          </YStack>
        )}
      </Pressable>
    </Link>
  );
}

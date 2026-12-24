import type { ReactNode } from "react";
import { YStack } from "tamagui";

import { useStore } from "../../client/hooks/useStore";
import { STORY_COLUMN } from "../../client/logic/storyLayout";
import { keyboardHeight } from "../../client/platform/platformKeyboard";
import { useScreenInsets } from "./useScreenInsets";

interface PageDockProps {
  children: ReactNode;
  /** Draws no line above what has one of its own. */
  hasEdge?: boolean;
}

const LEAST_FOOT = 10;

/** Holds a page's main action at the bottom of the screen, under the part that scrolls. */
export function PageDock({ children, hasEdge = false }: PageDockProps) {
  const { bottom } = useScreenInsets();
  const keyboardUp = useStore(keyboardHeight) > 0;

  return (
    <YStack
      bg="background"
      {...(!hasEdge && { borderTopWidth: 1, borderColor: "soft", px: "4", pt: "2.5" })}
      pb={keyboardUp ? LEAST_FOOT : Math.max(LEAST_FOOT, bottom)}
    >
      <YStack w="100%" maxW={STORY_COLUMN} self="center" gap="2">
        {children}
      </YStack>
    </YStack>
  );
}

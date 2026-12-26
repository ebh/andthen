import type { ReactNode } from "react";
import { Configuration, XStack, YStack } from "tamagui";

import { PAGE_EDGE } from "../../client/logic/storyLayout";
import { animations } from "../../client/platform/platformAnimations";
import { Wordmark } from "./Wordmark";

interface PageBarProps {
  hidden: boolean;
  wide: boolean;
  /** Names the page in a store app's header, for a page whose bar holds nothing else. */
  title?: string;
  /** Stands over a page there is nowhere to go from. */
  alone?: boolean;
  /** The last thing in the bar is bare text, which stands at the page's margin. A button has room of its own. */
  endsInText?: boolean;
  children: ReactNode;
}

const HEIGHT = 56;
const ROOM = 64;

export function PageBar({ hidden, alone = false, endsInText = false, children }: PageBarProps) {
  return (
    <Configuration animationDriver={animations}>
      <XStack
        position="absolute"
        z={2}
        t={0}
        l={0}
        r={0}
        minH={HEIGHT}
        pl={PAGE_EDGE}
        pr={endsInText ? PAGE_EDGE : 12}
        py="1"
        gap="3"
        items="center"
        justify="space-between"
        bg="background"
        borderBottomWidth={1}
        borderColor="soft"
        transition="quickLessBouncy"
        y={hidden ? -HEIGHT - 4 : 0}
        opacity={hidden ? 0 : 1}
        pointerEvents={hidden ? "none" : "auto"}
        aria-hidden={hidden}
      >
        <YStack shrink={0}>
          <Wordmark isLink={!alone} />
        </YStack>
        {children}
      </XStack>
    </Configuration>
  );
}

export function usePageBarRoom(_wide: boolean): number {
  return ROOM;
}

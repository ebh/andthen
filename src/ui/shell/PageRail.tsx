import type { ReactNode } from "react";
import { ScrollView, YStack } from "tamagui";

import { RAIL_EDGE, RAIL_TOP, RAIL_WIDTH } from "../../client/logic/storyLayout";
import { Wordmark } from "./Wordmark";
import { YourStoriesLink } from "./YourStoriesLink";

interface PageRailProps {
  /** How far the rail stands from the window's edge. */
  offset: number;
  /** Names the rail as a region, where it holds more than the way home. */
  label?: string;
  /** Holds the content to the rail's height, for content that fits itself to the room. */
  fillsHeight?: boolean;
  /** Stands beside a page there is nowhere to go from. */
  alone?: boolean;
  children?: ReactNode;
}

export const RAIL_GAP = 18;

const RAIL_PADDING = {
  paddingTop: RAIL_TOP,
  paddingRight: 20,
  paddingLeft: RAIL_EDGE,
  gap: RAIL_GAP,
} as const;

/** The column at the left of a desk's page: the wordmark, the way back and what the page puts there. */
export function PageRail({
  offset,
  label,
  fillsHeight = false,
  alone = false,
  children,
}: PageRailProps) {
  return (
    <YStack
      {...(label !== undefined && { role: "complementary", "aria-label": label })}
      position="absolute"
      t={0}
      b={0}
      l={offset}
      z={3}
      w={RAIL_WIDTH}
      bg="background"
    >
      <ScrollView
        flex={1}
        contentContainerStyle={{ ...RAIL_PADDING, ...(fillsHeight && { height: "100%" }) }}
      >
        <YStack items="flex-start" shrink={0}>
          <Wordmark isLink={!alone} />
          {!alone && (
            <YStack mt={7} ml={3}>
              <YourStoriesLink />
            </YStack>
          )}
        </YStack>
        {children}
      </ScrollView>
    </YStack>
  );
}

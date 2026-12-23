import type { ReactNode } from "react";
import { YStack } from "tamagui";

import type { ScrollPosition } from "../../client/logic/barHiding";
import {
  MARGIN_GAP,
  MARGIN_WIDTH,
  RAIL_WIDTH,
  STORY_COLUMN,
  type StoryLayout,
} from "../../client/logic/storyLayout";
import type { PageScroller } from "../../client/services/pageScroller";
import { AnnouncementRegion } from "../shell/AnnouncementRegion";
import { EdgeFade } from "../shell/EdgeFade";
import { useScreenInsets } from "../shell/useScreenInsets";
import { PageBar } from "../shell/PageBar";
import { OpeningStory } from "./OpeningStory";
import { PageScroll } from "../shell/PageScroll";

interface StoryFrameProps {
  layout: StoryLayout;
  topRoom: number;
  bar: ReactNode;
  barHidden?: boolean;
  rail: ReactNode;
  scroller?: PageScroller;
  onScrollPosition?: (position: ScrollPosition) => void;
  onPressPage?: (() => void) | undefined;
  shown?: boolean;
  children: ReactNode;
}

const PAGE_PADDING = 20;
const DESK_TOP = 40;

export function topRoomFor(layout: StoryLayout, barRoom: number): number {
  return layout.kind === "desk" ? DESK_TOP : barRoom;
}

export function StoryFrame({
  layout,
  topRoom,
  bar,
  barHidden = false,
  rail,
  scroller,
  onScrollPosition,
  onPressPage,
  shown = true,
  children,
}: StoryFrameProps) {
  const { bottom } = useScreenInsets();
  const desk = layout.kind === "desk";
  const wide = layout.kind !== "phone";

  const sides = {
    pl: desk ? RAIL_WIDTH + layout.sideRoom + PAGE_PADDING : PAGE_PADDING,
    pr: PAGE_PADDING + (desk ? layout.sideRoom : 0),
  };

  return (
    <>
      {desk && rail}
      <PageBarFor desk={desk} hidden={barHidden} wide={wide}>
        {bar}
      </PageBarFor>
      <PageScroll
        ownsInsets
        {...(scroller !== undefined && { scroller })}
        {...(onScrollPosition !== undefined && { onScrollPosition })}
      >
        <YStack
          bg="background"
          grow={1}
          pt={topRoom}
          {...sides}
          opacity={shown ? 1 : 0}
          {...(onPressPage !== undefined && { onPress: onPressPage })}
        >
          <YStack
            w="100%"
            self="center"
            {...(wide && { maxW: STORY_COLUMN + MARGIN_GAP + MARGIN_WIDTH })}
          >
            {children}
          </YStack>
        </YStack>
      </PageScroll>
      {!shown && (
        <YStack position="absolute" t={0} l={0} r={0} pt={topRoom} {...sides} pointerEvents="none">
          <YStack
            w="100%"
            self="center"
            {...(wide && { maxW: STORY_COLUMN + MARGIN_GAP + MARGIN_WIDTH })}
          >
            <YStack {...(wide && { maxW: STORY_COLUMN })}>
              <OpeningStory />
            </YStack>
          </YStack>
        </YStack>
      )}
      <AnnouncementRegion />
      {bottom > 0 && <EdgeFade edge="bottom" height={bottom + 6} />}
    </>
  );
}

function PageBarFor({
  desk,
  hidden,
  wide,
  children,
}: {
  desk: boolean;
  hidden: boolean;
  wide: boolean;
  children: ReactNode;
}) {
  return desk ? null : (
    <PageBar hidden={hidden} wide={wide}>
      {children}
    </PageBar>
  );
}

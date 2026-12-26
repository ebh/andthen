import { useState, type ReactNode } from "react";
import { useWindowDimensions } from "react-native";
import { XStack, YStack, isWeb } from "tamagui";

import { useStore } from "../../client/hooks/useStore";
import { useStoryLayout } from "../../client/hooks/useStoryLayout";
import { toolsInPage } from "../../client/logic/storyDock";
import {
  MARGIN_GAP,
  MARGIN_WIDTH,
  STORY_COLUMN,
  isDockCrowded,
  pageSides,
  topRoomFor,
} from "../../client/logic/storyLayout";
import { keyboardHeight } from "../../client/platform/platformKeyboard";
import { createFieldInView } from "../../client/services/fieldInView";
import { createPageScroller } from "../../client/services/pageScroller";
import { reduceMotion } from "../../client/services/reduceMotion";
import { EdgeFade } from "./EdgeFade";
import { KeyboardFrame } from "./KeyboardFrame";
import { PageBar, usePageBarRoom } from "./PageBar";
import { PageDock } from "./PageDock";
import { PageFieldsContext } from "./PageFieldsContext";
import { PageRail } from "./PageRail";
import { PageScroll } from "./PageScroll";
import { useScreenInsets } from "./useScreenInsets";
import { YourStoriesLink } from "./YourStoriesLink";

interface SimplePageProps {
  children: ReactNode;
  /** What a store app's header calls the page. */
  title?: string;
  /** What a desk's rail says under the way home. */
  rail?: ReactNode;
  /**
   * The page's main action and what is said about it. It follows the text, or is docked at the bottom
   * of a screen held in the hand, above the keyboard.
   */
  action?: ReactNode;
  /** Draws no line above a docked action that has one of its own. */
  actionHasEdge?: boolean;
  /** Comes after the action where that follows the text. */
  below?: ReactNode;
  /** Called for a press on the empty page under everything on it. */
  onPressEmpty?: () => void;
  /** Stands in for the whole app, so there is nowhere to go from it. */
  alone?: boolean;
  /**
   * Keeps the header a store app's screen already has, such as home's large title, in place of the
   * page's own bar. iOS then makes room under it.
   */
  keepsHeader?: boolean;
  /** Runs into the room beside the text on a wide screen, for a page that sets out its own columns. */
  fillsColumn?: boolean;
}

/** A page with one thing to say or ask, laid out in the story page's column. */
export function SimplePage({
  children,
  title,
  rail,
  action,
  actionHasEdge = false,
  below,
  onPressEmpty,
  alone = false,
  keepsHeader = false,
  fillsColumn = false,
}: SimplePageProps) {
  const layout = useStoryLayout();
  const { top, bottom } = useScreenInsets();
  const still = useStore(reduceMotion);
  const desk = layout.kind === "desk";
  const phone = layout.kind === "phone";
  const topGap = phone ? "2.5" : desk ? "0" : "5";
  const hasWayBack = isWeb && !desk && !alone;
  const barRoom = usePageBarRoom(!phone);
  const headerKept = keepsHeader && !isWeb;
  // Outside the navigator a store app has no header to clear.
  const ownRoom = alone && !isWeb ? top : topRoomFor(layout, barRoom);
  const topRoom = headerKept ? 0 : ownRoom;
  const docked = useIsActionDocked() && action !== undefined;
  const [scroller] = useState(createPageScroller);
  const [{ bodyRef, actionRef, fields, moved }] = useState(() => createFieldInView(scroller));
  const { left, right } = pageSides(layout);

  return (
    <PageFieldsContext value={fields}>
      <KeyboardFrame>
        {desk && (
          <PageRail offset={layout.sideRoom} alone={alone}>
            {rail}
          </PageRail>
        )}
        {!desk && !headerKept && (isWeb || !alone) && (
          <PageBar
            hidden={false}
            wide={!phone}
            {...(title !== undefined && { title })}
            alone={alone}
          >
            {null}
          </PageBar>
        )}
        <PageScroll
          ownsInsets={!headerKept}
          scroller={scroller}
          onScrollPosition={(position) => {
            moved(position, { coveredAbove: topRoom, animates: !isWeb && !still });
          }}
        >
          <YStack
            ref={bodyRef}
            bg="background"
            grow={1}
            pt={topRoom}
            pb={docked ? "7" : Math.max(28, bottom)}
            pl={left}
            pr={right}
          >
            <YStack
              w="100%"
              self="center"
              {...(!phone && { maxW: STORY_COLUMN + MARGIN_GAP + MARGIN_WIDTH })}
            >
              {/* Not in the bar's corner, where home has its link to Settings: a second tap would open that. */}
              {hasWayBack && (
                <XStack pt={topGap} my="-2">
                  <YourStoriesLink />
                </XStack>
              )}
              <YStack
                w="100%"
                {...(!fillsColumn && { maxW: STORY_COLUMN })}
                self={desk ? "flex-start" : "center"}
                pt={hasWayBack ? "3.5" : topGap}
                gap="3.5"
              >
                {children}
                {!docked && action !== undefined && (
                  <YStack ref={actionRef} gap="2" items="flex-start">
                    {action}
                  </YStack>
                )}
                {below}
              </YStack>
            </YStack>
            {onPressEmpty !== undefined && <YStack grow={1} onPress={onPressEmpty} />}
          </YStack>
        </PageScroll>
        {docked && (
          <PageDock hasEdge={actionHasEdge} onHeightChange={fields.changed}>
            {action}
          </PageDock>
        )}
        {!docked && bottom > 0 && <EdgeFade edge="bottom" height={bottom + 6} />}
      </KeyboardFrame>
    </PageFieldsContext>
  );
}

/** Whether the page's action is at the bottom of the screen, and not in the page after the text. */
export function useIsActionDocked(): boolean {
  return !toolsInPage(useStoryLayout().kind, useStore(keyboardHeight) > 0);
}

/** Whether what is said about the docked action goes in the page instead, to leave a field in view. */
export function useIsDockCrowded(hasLongError = false): boolean {
  const docked = useIsActionDocked();
  const layout = useStoryLayout();
  const { height } = useWindowDimensions();
  const keyboard = useStore(keyboardHeight);

  return docked && isDockCrowded(layout, height - keyboard, hasLongError);
}

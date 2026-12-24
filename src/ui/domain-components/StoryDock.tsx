import type { ReactNode } from "react";
import { Button, Configuration, XStack, YStack } from "tamagui";

import type { Dock } from "../../client/logic/storyDock";
import {
  MARGIN_GAP,
  MARGIN_WIDTH,
  RAIL_WIDTH,
  STORY_COLUMN,
  type StoryLayout,
} from "../../client/logic/storyLayout";
import { animations } from "../../client/platform/platformAnimations";
import { AboveKeyboard } from "../shell/AboveKeyboard";
import { buttonTextStyle, primaryButton } from "../shell/buttonStyles";
import { Chevron } from "../shell/Chevron";
import { EdgeFade, FADE } from "../shell/EdgeFade";
import { useScreenInsets } from "../shell/useScreenInsets";

interface StoryDockProps {
  dock: Dock;
  layout: StoryLayout;
  keyboardUp: boolean;
  hidden: boolean;
  authorBar: ReactNode;
  writingTools: ReactNode;
  arrivedText: string;
  onWrite: () => void;
  onGoToArrived: () => void;
  onHeight: (height: number) => void;
}

const LEAST_FOOT = 10;

export function StoryDock({
  dock,
  layout,
  keyboardUp,
  hidden,
  authorBar,
  writingTools,
  arrivedText,
  onWrite,
  onGoToArrived,
  onHeight,
}: StoryDockProps) {
  const { bottom } = useScreenInsets();
  const foot = keyboardUp ? LEAST_FOOT : Math.max(LEAST_FOOT, bottom);
  const desk = layout.kind === "desk";

  return (
    <AboveKeyboard>
      <YStack
        pointerEvents="box-none"
        pl={desk ? RAIL_WIDTH + layout.sideRoom : 0}
        pr={desk ? layout.sideRoom : 0}
        onLayout={(event) => {
          onHeight(event.nativeEvent.layout.height);
        }}
      >
        {/* One place for both docks: a bar that remounts loses its open menu, or the press on it. */}
        {(dock.type === "author" || (dock.type === "write" && dock.author)) && (
          <YStack pb={dock.type === "author" ? foot : 8}>{authorBar}</YStack>
        )}
        {dock.type === "write" && (
          <WritingBar layout={layout} foot={foot}>
            {writingTools}
          </WritingBar>
        )}
        {dock.type === "arrived" && (
          <XStack
            justify="center"
            px={20}
            pb={bottom > 0 ? bottom + 8 : 20}
            pointerEvents="box-none"
          >
            <Button
              {...primaryButton}
              bg="color hover:color press:color focus:color"
              rounded={24}
              shrink={1}
              gap={10}
              onPress={onGoToArrived}
            >
              <Button.Text {...buttonTextStyle} shrink={1} color="on-color">
                {arrivedText}
              </Button.Text>
              <YStack mt={-4}>
                <Chevron to="down" color="on-color" />
              </YStack>
            </Button>
          </XStack>
        )}
        {dock.type === "go" && (
          <MainButtonBar layout={layout} foot={foot} hidden={hidden}>
            <Button {...primaryButton} w="100%" onPress={onWrite}>
              {dock.label}
            </Button>
          </MainButtonBar>
        )}
      </YStack>
    </AboveKeyboard>
  );
}

interface BarProps {
  layout: StoryLayout;
  foot: number;
  children: ReactNode;
}

function WritingBar({ layout, foot, children }: BarProps) {
  if (layout.kind === "phone") {
    return (
      <YStack bg="background" pl={10} pr={12} pb={foot}>
        {children}
      </YStack>
    );
  }

  return (
    <YStack bg="background" px={20} pb={foot}>
      <YStack w="100%" maxW={STORY_COLUMN + MARGIN_GAP + MARGIN_WIDTH} self="center">
        {children}
      </YStack>
    </YStack>
  );
}

function MainButtonBar({ layout, foot, hidden, children }: BarProps & { hidden: boolean }) {
  const phone = layout.kind === "phone";
  const desk = layout.kind === "desk";

  return (
    <Configuration animationDriver={animations}>
      <YStack
        overflow="hidden"
        pointerEvents="box-none"
        // Room to draw the fade in, which adds nothing to the height the dock gives.
        {...(desk && { mt: -FADE, pt: FADE })}
      >
        <YStack
          bg="background"
          borderTopWidth={desk ? 0 : 1}
          borderColor="soft"
          pt={10}
          px={phone ? 16 : 20}
          pb={desk ? 16 : foot}
          items="center"
          transition="quickLessBouncy"
          y={hidden ? 140 : 0}
          opacity={hidden ? 0 : 1}
          pointerEvents={hidden ? "none" : "auto"}
          aria-hidden={hidden}
        >
          {desk && (
            <YStack position="absolute" t={-FADE} l={0} r={0} h={FADE} pointerEvents="none">
              <EdgeFade edge="bottom" height={FADE} />
            </YStack>
          )}
          {phone ? (
            <YStack w="100%" maxW={480}>
              {children}
            </YStack>
          ) : (
            <XStack w="100%" maxW={STORY_COLUMN + MARGIN_GAP + MARGIN_WIDTH} gap={MARGIN_GAP}>
              <YStack flex={1} maxW={STORY_COLUMN}>
                {children}
              </YStack>
              <YStack w={MARGIN_WIDTH} />
            </XStack>
          )}
        </YStack>
      </YStack>
    </Configuration>
  );
}

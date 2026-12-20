import type { Ref } from "react";
import { Button, Paragraph, Progress, type TamaguiElement, XStack, YStack } from "tamagui";

import { headline, isMyTurn, turnHolder } from "../../client/logic/storyRules";
import { timeLeftPercent, writersRowContent } from "../../client/logic/writersRow";
import type { StoryView } from "../../shared/api";

interface WritersRowProps {
  view: StoryView;
  now: number;
  onOpenSheet: () => void;
  /** The row's button, so the page can return focus to it when the sheet closes. */
  buttonRef: Ref<TamaguiElement>;
}

/**
 * Each writer's initials in turn order from whoever holds the turn, with a bar under the holder's
 * that empties as their time runs out. The bar is decorative here: the button's words say whose
 * turn it is, and the sheet says how long is left. Pressing the row opens the story sheet. The holder's
 * initials are filled and the words say whose turn it is, so colour is not the only sign.
 */
export function WritersRow({ view, now, onOpenSheet, buttonRef }: WritersRowProps) {
  const { writers, hiddenCount } = writersRowContent(view);
  const { endsAt } = view.turn;

  return (
    <YStack role="region" aria-label="Turn" gap="1" items="flex-start">
      <Button
        ref={buttonRef}
        variant="quiet"
        size="xl"
        aria-haspopup="dialog"
        aria-live="polite"
        onPress={onOpenSheet}
      >
        <XStack items="flex-start" gap="2">
          {writers.map((writer) => (
            <YStack key={writer.id} gap="1">
              <Initials initials={writer.initials} hasTurn={writer.hasTurn} />
              {writer.hasTurn && endsAt !== null && (
                <Progress
                  aria-hidden
                  value={timeLeftPercent(endsAt, now)}
                  w="100%"
                  minW="0"
                  h="1"
                  bg="border-color"
                >
                  <Progress.Indicator bg="primary" />
                </Progress>
              )}
            </YStack>
          ))}
          {hiddenCount > 0 && (
            <Paragraph aria-hidden color="muted">
              +{hiddenCount.toString()}
            </Paragraph>
          )}
        </XStack>
        <Button.Text
          color={isMyTurn(view) ? "primary" : "color"}
          fontWeight={isMyTurn(view) ? "600" : "400"}
        >
          {headline(view, turnHolder(view)?.displayName ?? null)}
        </Button.Text>
      </Button>
    </YStack>
  );
}

function Initials({ initials, hasTurn }: { initials: string; hasTurn: boolean }) {
  const shape = {
    "aria-hidden": true,
    w: "9",
    h: "9",
    rounded: "full",
    items: "center",
    justify: "center",
  } as const;

  return hasTurn ? (
    <YStack {...shape} theme="brand" bg="background">
      <Paragraph fontWeight="600">{initials}</Paragraph>
    </YStack>
  ) : (
    <YStack {...shape} borderWidth={1} borderColor="border-color">
      <Paragraph fontWeight="600" color="muted">
        {initials}
      </Paragraph>
    </YStack>
  );
}

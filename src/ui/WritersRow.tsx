import { Button, Paragraph, Progress, XStack, YStack } from "tamagui";

import { describeTimeLeft } from "../client/format";
import { headline, turnHolder } from "../client/storyRules";
import { timeLeftPercent, writersRowContent } from "../client/writersRow";
import type { StoryView } from "../shared/api";

interface WritersRowProps {
  view: StoryView;
  now: number;
  onOpenSheet: () => void;
}

/**
 * Each writer's initials in turn order from whoever holds the turn, with a bar under the holder's
 * that empties as their time runs out. Pressing the row opens the story sheet. The holder's
 * initials are filled and the words say whose turn it is, so colour is not the only sign.
 */
export function WritersRow({ view, now, onOpenSheet }: WritersRowProps) {
  const { writers, hiddenCount } = writersRowContent(view);
  const { endsAt } = view.turn;

  return (
    <YStack role="region" aria-label="Turn" gap="1" items="flex-start">
      <Button
        variant="quiet"
        size="xl"
        aria-haspopup="dialog"
        aria-live="polite"
        onPress={onOpenSheet}
      >
        <XStack items="center" gap="2">
          {writers.map((writer) => (
            <Initials key={writer.id} initials={writer.initials} hasTurn={writer.hasTurn} />
          ))}
          {hiddenCount > 0 && (
            <Paragraph aria-hidden color="muted">
              +{hiddenCount.toString()}
            </Paragraph>
          )}
        </XStack>
        <Button.Text>{headline(view, turnHolder(view)?.displayName ?? null)}</Button.Text>
      </Button>
      {endsAt !== null && (
        <Progress
          aria-label="Time left"
          getValueLabel={() => describeTimeLeft(endsAt, now)}
          value={timeLeftPercent(endsAt, now)}
          w="9"
          h="1"
          ml="3"
        >
          <Progress.Indicator />
        </Progress>
      )}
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

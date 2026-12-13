import type { ReactNode } from "react";
import { Button, Paragraph, YStack, useMedia } from "tamagui";

import { describeTimeLeft } from "../client/format";
import { canSkipTurn, headline, isMyTurn, skipLabel, turnHolder } from "../client/storyRules";
import type { StoryView } from "../shared/api";

interface TurnBannerProps {
  view: StoryView;
  now: number;
  skipping: boolean;
  onSkip: () => void;
  /** Shown between the time left and the skip button. */
  turnOrder?: ReactNode;
}

/** Whose turn it is, how long is left, the turn order, and a skip button when the server would accept one. */
export function TurnBanner({ view, now, skipping, onSkip, turnOrder }: TurnBannerProps) {
  const media = useMedia();
  const holder = turnHolder(view);

  return (
    <YStack role="region" aria-label="Turn" gap="2" items="flex-start">
      {/* The only live region here: it changes when the turn moves, not every minute. */}
      <Paragraph
        role="status"
        fontFamily="story"
        fontSize={media.md ? "3xl" : "xl"}
        lineHeight={media.md ? "3xl" : "xl"}
        fontWeight="600"
        color={isMyTurn(view) ? "primary" : "color"}
      >
        {headline(view, holder?.displayName ?? null)}
      </Paragraph>
      {view.turn.endsAt !== null && (
        <Paragraph color="muted">{describeTimeLeft(view.turn.endsAt, now)}</Paragraph>
      )}
      {turnOrder}
      {canSkipTurn(view) && (
        <Button size="xl" variant="outlined" disabled={skipping} onPress={onSkip}>
          {skipLabel(skipping, holder?.displayName ?? null)}
        </Button>
      )}
    </YStack>
  );
}

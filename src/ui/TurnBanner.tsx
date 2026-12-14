import type { ReactNode } from "react";
import { Button, Paragraph, YStack } from "tamagui";

import { describeTimeLeft } from "../client/format";
import { canSkipTurn, headline, isMyTurn, skipLabel, turnHolder } from "../client/storyRules";
import type { StoryView } from "../shared/api";

interface TurnBannerProps {
  view: StoryView;
  now: number;
  skipping: boolean;
  /** Why the last skip failed, shown under the skip button. */
  skipError: string | null;
  onSkip: () => void;
  turnOrder?: ReactNode;
}

/** Whose turn it is, how long is left, and a skip button when the server would accept one. */
export function TurnBanner({ view, now, skipping, skipError, onSkip, turnOrder }: TurnBannerProps) {
  const holder = turnHolder(view);

  return (
    <YStack role="region" aria-label="Turn" gap="2" items="flex-start">
      {/* The only status region here: it changes when the turn moves, not every minute. */}
      <Paragraph
        role="status"
        fontFamily="story"
        fontSize="xl md:3xl"
        lineHeight="xl md:3xl"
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
        <>
          <Button size="xl" variant="outlined" disabled={skipping} onPress={onSkip}>
            {skipLabel(skipping, holder?.displayName ?? null)}
          </Button>
          <Paragraph role="alert" minH="6" color="error">
            {skipError}
          </Paragraph>
        </>
      )}
    </YStack>
  );
}

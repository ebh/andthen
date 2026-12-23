import { useState } from "react";
import { Button, H2, Paragraph, XStack, YStack } from "tamagui";

import { rejoinStory } from "../../client/api/api";
import { joinOutcome } from "../../client/logic/joinOutcome";
import { describeFailure } from "../../client/logic/messages";
import { MAX_PARTICIPANTS } from "../../shared/validation";
import { BlocksLoadFailure } from "./BlocksLoadFailure";
import { Opening } from "./Opening";
import { pageTitleStyle } from "../shell/textStyles";
import { YourStoriesLink } from "./YourStoriesLink";

interface RejoinProps {
  storyId: string;
  /** The name the writer had in the story. */
  displayName: string;
  /** The story's first passage, to tell which story this is. */
  opening: string;
  /** The user ID of the opening's author: the user may have blocked them. Missing means unknown. */
  openingAuthorId: string | undefined;
  openingIsMine: boolean;
  /** Called after the server accepts the rejoin, or says the writer is already back in. */
  onRejoined: () => void;
}

/** What a browser that left the story sees at its address: one button to come back. */
export function Rejoin({
  storyId,
  displayName,
  opening,
  openingAuthorId,
  openingIsMine,
  onRejoined,
}: RejoinProps) {
  const [error, setError] = useState<string | null>(null);
  const [rejoining, setRejoining] = useState(false);
  const [full, setFull] = useState(false);

  const rejoin = (): void => {
    setRejoining(true);
    setError(null);
    void (async () => {
      const result = await rejoinStory(storyId);
      setRejoining(false);
      const outcome = joinOutcome(result);
      if (outcome.type === "joined") {
        onRejoined();
        return;
      }

      setFull(!outcome.canRetry);
      setError(describeFailure(outcome.failure, FAILURE_MESSAGES));
    })();
  };

  return (
    <YStack gap="3" items="flex-start">
      <H2 {...pageTitleStyle}>You left this story</H2>
      <Paragraph fontFamily="story" fontSize="lg" lineHeight="lg" color="muted" numberOfLines={3}>
        <Opening text={opening} authorId={openingAuthorId} isMine={openingIsMine} quoted />
      </Paragraph>
      <BlocksLoadFailure hidesText={openingAuthorId !== undefined && !openingIsMine} />
      <Paragraph>Rejoin as {displayName}. You’ll take the last place in the turn order.</Paragraph>
      <Paragraph role="alert" minH="6" color="error">
        {error}
      </Paragraph>
      <XStack flexWrap="wrap" items="center" gap="4">
        <Button size="xl" theme="brand" disabled={rejoining || full} onPress={rejoin}>
          {rejoining ? "Rejoining…" : `Rejoin as ${displayName}`}
        </Button>
        <YourStoriesLink />
      </XStack>
    </YStack>
  );
}

const FAILURE_MESSAGES = {
  story_full: `This story is full (${MAX_PARTICIPANTS.toString()} writers), so you can’t rejoin it.`,
  stale_turn: "The story just changed. Try again.",
};

import { Button, H2, Paragraph, XStack, YStack } from "tamagui";

import { useRejoin } from "../../client/hooks/useRejoin";
import { BlocksLoadFailure } from "./BlocksLoadFailure";
import { Opening } from "./Opening";
import { pageTitleStyle } from "../shell/textStyles";
import { YourStoriesLink } from "../shell/YourStoriesLink";

interface RejoinProps {
  storyId: string;
  /** The name the writer had in the story. */
  displayName: string;
  /** The story's first passage, to tell which story this is. */
  opening: string;
  /** The user ID of the opening's author: the user may have blocked them. Missing means unknown. */
  openingAuthorId: string | undefined;
  openingIsMine: boolean;
  /** Called after the rejoin, or when the story's page has something else to show. */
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
  const { rejoin, rejoining, error, full } = useRejoin(storyId, onRejoined);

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

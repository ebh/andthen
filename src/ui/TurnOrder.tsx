import { Paragraph, YStack, useMedia } from "tamagui";

import type { StoryView } from "../shared/api";

interface TurnOrderProps {
  view: StoryView;
}

export function TurnOrder({ view }: TurnOrderProps) {
  const media = useMedia();

  return (
    <YStack
      role="list"
      aria-label="Turn order"
      flexDirection={media.md ? "column" : "row"}
      flexWrap="wrap"
      gap={media.md ? "1" : "2"}
      mt={media.md ? "4" : undefined}
    >
      {view.participants.map((participant) => (
        <Paragraph
          key={participant.id}
          role="listitem"
          px="2.5"
          py="1"
          rounded="lg"
          bg={participant.id === view.turn.holderId ? "highlight" : "background"}
          fontWeight={participant.id === view.turn.holderId ? "600" : "400"}
          color={participant.id === view.turn.holderId ? "color" : "muted"}
        >
          {participant.displayName}
          {participant.id === view.me ? " (you)" : ""}
        </Paragraph>
      ))}
    </YStack>
  );
}

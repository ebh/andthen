import { Paragraph, YStack } from "tamagui";

import type { StoryView } from "../shared/api";

interface TurnOrderProps {
  view: StoryView;
}

export function TurnOrder({ view }: TurnOrderProps) {
  return (
    <YStack
      role="list"
      aria-label="Turn order"
      flexDirection="row md:column"
      flexWrap="wrap"
      gap="2 md:1"
      mt="md:4"
    >
      {view.participants.map((participant) => (
        <YStack key={participant.id} role="listitem">
          <Paragraph
            px="2.5"
            py="1"
            rounded="lg"
            bg={participant.id === view.turn.holderId ? "highlight" : "background"}
            fontWeight={participant.id === view.turn.holderId ? "600" : "400"}
            color={participant.id === view.turn.holderId ? "color" : "muted"}
          >
            {participant.displayName}
            {turnOrderNote(participant.id === view.me, participant.id === view.turn.holderId)}
          </Paragraph>
        </YStack>
      ))}
    </YStack>
  );
}

/** Colour alone must not say who writes, so the holder also gets words after their name. */
function turnOrderNote(isMe: boolean, hasTurn: boolean): string {
  if (isMe && hasTurn) {
    return " (you have the turn)";
  }
  if (isMe) {
    return " (you)";
  }
  return hasTurn ? " (has the turn)" : "";
}

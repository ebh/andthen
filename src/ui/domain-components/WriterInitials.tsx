import { Text, YStack } from "tamagui";

import { fixedTextSize } from "../shell/textStyles";

export function WriterInitials({ initials, hasTurn }: { initials: string; hasTurn: boolean }) {
  return (
    <YStack
      aria-hidden
      w={28}
      h={28}
      rounded={14}
      shrink={0}
      items="center"
      justify="center"
      bg={hasTurn ? "primary" : "transparent"}
      borderWidth={hasTurn ? 0 : 1}
      borderColor="border-color"
    >
      <Text
        {...fixedTextSize}
        fontFamily="body"
        fontSize={11.5}
        fontWeight="600"
        color={hasTurn ? "on-primary" : "muted"}
      >
        {initials}
      </Text>
    </YStack>
  );
}

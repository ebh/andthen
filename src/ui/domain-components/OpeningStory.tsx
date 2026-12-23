import { Paragraph, Spinner, YStack } from "tamagui";

import { noteStyle } from "../shell/textStyles";

export function OpeningStory() {
  return (
    <YStack role="status" items="center" gap={14} pt="24vh">
      <Spinner color="primary" />
      <Paragraph {...noteStyle} color="muted">
        Opening the story…
      </Paragraph>
    </YStack>
  );
}

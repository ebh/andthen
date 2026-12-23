import { Paragraph, Spinner, YStack } from "tamagui";

import { useHasWaited } from "../../client/hooks/useHasWaited";
import { noteStyle } from "../shell/textStyles";

export function OpeningStory() {
  const waited = useHasWaited();

  return (
    <YStack role="status" items="center" gap={14} pt="24vh" opacity={waited ? 1 : 0}>
      <Spinner color="primary" />
      <Paragraph {...noteStyle} color="muted">
        Opening the story…
      </Paragraph>
    </YStack>
  );
}

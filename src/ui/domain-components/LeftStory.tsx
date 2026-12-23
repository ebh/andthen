import { Button, Paragraph, YStack } from "tamagui";

import { useRejoin } from "../../client/hooks/useRejoin";
import { isolated } from "../../client/logic/turnSummary";
import { focusOrAnnounce } from "../../client/platform/platformFocus";
import { primaryButton } from "../shell/buttonStyles";
import { noteStyle } from "../shell/textStyles";

const LEFT = "You left the story.";

interface LeftStoryProps {
  storyId: string;
  displayName: string;
  onRejoined: () => void;
}

export function LeftStory({ storyId, displayName, onRejoined }: LeftStoryProps) {
  const { rejoin, rejoining, error, full } = useRejoin(storyId, onRejoined);

  return (
    <YStack gap={12} items="flex-start">
      <YStack gap={12}>
        <Paragraph
          ref={sayTheyLeft}
          tabIndex={-1}
          outlineStyle="none"
          {...noteStyle}
          fontWeight="600"
        >
          {LEFT}
        </Paragraph>
        <Paragraph {...noteStyle} color="muted">
          Your passages stay in it under your name.
        </Paragraph>
      </YStack>
      {error !== null && (
        <Paragraph role="alert" {...noteStyle} color="error">
          {error}
        </Paragraph>
      )}
      <Button {...primaryButton} disabled={rejoining || full} onPress={rejoin}>
        {rejoining ? "Rejoining…" : `Rejoin as ${isolated(displayName)}`}
      </Button>
    </YStack>
  );
}

// Outside the component, so that it runs once and not on each render.
function sayTheyLeft(line: unknown): void {
  focusOrAnnounce(line, LEFT);
}

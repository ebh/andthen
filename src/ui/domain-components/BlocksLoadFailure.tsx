import { Button, Paragraph, YStack } from "tamagui";

import { useBlocks } from "../../client/hooks/useBlocks";
import { secondaryButton } from "../shell/buttonStyles";
import { noteStyle } from "../shell/textStyles";

/** Says why text is hidden after the user's blocks failed to load, with a way to load them again. */
export function BlocksLoadFailure({ hidesText }: { hidesText: boolean }) {
  const { status, retrying, tryAgain } = useBlocks();

  if (!hidesText || status !== "failed") {
    return null;
  }

  return (
    <YStack gap={12} items="flex-start">
      {/* A screen reader announces a change of text only in a region that was there before it. The
          empty one is out of the flow, because an empty line has height in a store app. */}
      <YStack>
        <Paragraph
          role="status"
          {...noteStyle}
          color="muted"
          position={retrying ? "relative" : "absolute"}
        >
          {retrying ? "Loading blocked users…" : ""}
        </Paragraph>
        <Paragraph
          role="alert"
          {...noteStyle}
          color="muted"
          position={retrying ? "absolute" : "relative"}
        >
          {retrying
            ? ""
            : "Couldn’t load who you’ve blocked, so other writers’ passages are hidden."}
        </Paragraph>
      </YStack>
      <Button {...secondaryButton} aria-busy={retrying} onPress={tryAgain}>
        {retrying ? "Trying…" : "Try again"}
      </Button>
    </YStack>
  );
}

import { Button, Paragraph, YStack } from "tamagui";

import { useBlocks } from "../../client/hooks/useBlocks";

/** Says why text is hidden after the user's blocks failed to load, with a way to load them again. */
export function BlocksLoadFailure({ hidesText }: { hidesText: boolean }) {
  const { status, retrying, tryAgain } = useBlocks();

  if (!hidesText || status !== "failed") {
    return null;
  }

  return (
    <YStack gap="3" items="flex-start">
      {/* A screen reader announces a change of text only in a region that was there before it. The
          empty one is out of the flow, because an empty line has height in a store app. */}
      <YStack>
        <Paragraph role="status" color="muted" position={retrying ? "relative" : "absolute"}>
          {retrying ? "Loading blocked users…" : ""}
        </Paragraph>
        <Paragraph role="alert" color="error" position={retrying ? "absolute" : "relative"}>
          {retrying ? "" : "Couldn’t load blocked users."}
        </Paragraph>
      </YStack>
      <Button size="xl" variant="outlined" disabled={retrying} onPress={tryAgain}>
        {retrying ? "Trying again…" : "Try again"}
      </Button>
    </YStack>
  );
}

import { Button, Paragraph, XStack, YStack } from "tamagui";

import { useAppUpdate } from "../../client/platform/platformAppUpdate";
import { useClientOutdated } from "../../client/services/clientOutdated";
import { useScreenInsets } from "./useScreenInsets";

/**
 * A quiet bar under the page that says a newer version has been downloaded. It sits below the
 * scrolling page, not over it, so it never moves the story text or covers a control. The update
 * screen has its own button, so the bar steps aside for it.
 */
export function UpdateReady() {
  const { updateReady, applyUpdate } = useAppUpdate();
  const outdated = useClientOutdated();
  const { bottom } = useScreenInsets();

  // The status region is always present and only its content comes and goes: a screen reader
  // announces text added to a live region that already exists, but often misses one that appears whole.
  return (
    <YStack role="status" theme="level2" bg="background">
      {updateReady && !outdated && (
        <XStack
          mb={bottom}
          borderTopWidth={1}
          borderColor="border-color"
          px="5"
          py="3"
          gap="3"
          items="center"
          justify="center"
          flexWrap="wrap"
        >
          <Paragraph color="muted">A new version is ready.</Paragraph>
          <Button
            variant="outlined"
            size="xl"
            onPress={() => {
              // A refused restart leaves the bar up, so the person can press again.
              applyUpdate().catch(() => undefined);
            }}
          >
            Update
          </Button>
        </XStack>
      )}
    </YStack>
  );
}

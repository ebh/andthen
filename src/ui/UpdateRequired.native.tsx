import { H2, Paragraph, YStack } from "tamagui";

import { SimplePage } from "./SimplePage";

/**
 * The store apps cannot update themselves yet (#101), so this tells the reader to install the
 * latest version instead of offering a button that would do nothing.
 */
export function UpdateRequired() {
  return (
    <SimplePage>
      <YStack gap="3" items="flex-start">
        <H2 fontFamily="story" fontSize="2xl" lineHeight="2xl" fontWeight="600">
          Update to continue
        </H2>
        <Paragraph>This version of And then… is out of date.</Paragraph>
        <Paragraph>Install the latest version of the app to carry on.</Paragraph>
      </YStack>
    </SimplePage>
  );
}
